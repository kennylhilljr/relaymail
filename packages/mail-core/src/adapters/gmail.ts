import { z } from 'zod';
import type { Account, FolderRole, MailChange, Message, SyncPage } from '../schemas';
import { fromBase64, toPlainBase64 } from './bytes';
import { nearestColor } from './colors';
import {
  composeContent,
  decodeText,
  EditCollector,
  pickParts,
  readHeaders,
  sentCopy,
  textParts,
  type MimePart,
} from './incoming';
import { buildMime } from './mime';
import {
  createRequester,
  isNotFound,
  limitRequests,
  ProviderError,
  readCursor,
  readJson,
  systemClock,
  type Clock,
  type SendRequest,
} from './request';
import {
  ChangeRejectedError,
  SyncExpiredError,
  UncertainError,
  type Identity,
  type MailAdapter,
} from './types';

export const GMAIL_ORIGIN = 'https://gmail.googleapis.com';
const API = `${GMAIL_ORIGIN}/gmail/v1/users/me`;
const UPLOAD = `${GMAIL_ORIGIN}/upload/gmail/v1/users/me/messages/send?uploadType=multipart`;

/** What requests cost: https://developers.google.com/workspace/gmail/api/reference/quota */
const UNITS = {
  profile: 1,
  labels: 1,
  history: 2,
  list: 5,
  modify: 5,
  attachment: 20,
  batchModify: 50,
  message: 60,
  send: 100,
  thread: 120,
};
/** Gmail allows 6,000 units a minute. Loading mail stays below that, so there is room for what the user does. */
const LOADING_LIMIT = 4500;
const MINUTE = 60_000;
/** Longest time a sync keeps edits waiting while it saves up for the next batch. */
const LONGEST_PAUSE = 5000;

const OLDER_BATCH = 20;
const OLDER_LIMIT = 2000;
const REMEMBERED = 100;
const CHANGED_BATCH = 10;
/** From here on, one large request is cheaper than many small ones. */
const BATCH_EDITS_FROM = 10;

const PartSchema = z.object({
  partId: z.string().default(''),
  mimeType: z.string().default(''),
  filename: z.string().default(''),
  headers: z.array(z.object({ name: z.string(), value: z.string() })).default([]),
  body: z
    .object({
      size: z.number().default(0),
      data: z.string().default(''),
      attachmentId: z.string().optional(),
    })
    .default({ size: 0, data: '' }),
  get parts(): z.ZodDefault<z.ZodArray<typeof PartSchema>> {
    return z.array(PartSchema).default([]);
  },
});
type Part = z.infer<typeof PartSchema>;

const ReferenceSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  labelIds: z.array(z.string()).default([]),
});
const MessageSchema = ReferenceSchema.extend({ internalDate: z.coerce.number(), payload: PartSchema });
const ThreadSchema = z.object({ messages: z.array(MessageSchema).default([]) });
const MessageListSchema = z.object({
  messages: z.array(ReferenceSchema).default([]),
  nextPageToken: z.string().optional(),
});
const LabelListSchema = z.object({
  labels: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        type: z.string().optional(),
        color: z.object({ backgroundColor: z.string().default('') }).optional(),
      }),
    )
    .default([]),
});
const HistoryEntries = z.array(z.object({ message: ReferenceSchema })).default([]);
const HistoryLabels = z
  .array(z.object({ message: ReferenceSchema, labelIds: z.array(z.string()).default([]) }))
  .default([]);
const HistorySchema = z.object({
  historyId: z.string(),
  nextPageToken: z.string().optional(),
  history: z
    .array(
      z.object({
        messagesAdded: HistoryEntries,
        messagesDeleted: HistoryEntries,
        labelsAdded: HistoryLabels,
        labelsRemoved: HistoryLabels,
      }),
    )
    .default([]),
});

const CursorSchema = z.object({
  /** Gmail's bookmark. Changes up to here are known. */
  history: z.string(),
  /** Conversations with news that still have to be loaded. */
  changed: z.array(z.object({ id: z.string(), whole: z.boolean() })),
  /** Where loading older mail goes on. Null when that is finished. */
  older: z
    .object({
      page: z.string().nullable(),
      count: z.number(),
      /** Conversations that were just loaded as a whole. Their other messages are likely to come up next. */
      loaded: z.array(z.string()),
    })
    .nullable(),
});
type Cursor = z.infer<typeof CursorSchema>;

const FOLDER_NAMES = { inbox: 'Inbox', archive: 'Archive', sent: 'Sent', spam: 'Spam', trash: 'Trash' };
/** Gmail has no folders. These labels stand for one, and the first that a message has decides. */
const PLACES = [
  ['TRASH', 'trash'],
  ['SPAM', 'spam'],
  ['INBOX', 'inbox'],
] as const;

function folderFor(labels: ReadonlySet<string>): keyof typeof FOLDER_NAMES {
  const place = PLACES.find(([label]) => labels.has(label));
  return place?.[1] ?? (labels.has('SENT') ? 'sent' : 'archive');
}

/** Gmail's own labels are in capitals, such as CATEGORY_UPDATES. */
const isUserLabel = (id: string) => !/^[A-Z_]+$/.test(id);
const isMail = ({ labelIds }: { labelIds: readonly string[] }) =>
  !labelIds.includes('DRAFT') && !labelIds.includes('CHAT');

function headerOf({ headers }: Part, name: string): string {
  return headers.find((header) => header.name.toLowerCase() === name)?.value.trim() ?? '';
}

/** Counts what the last minute cost. */
class Quota {
  readonly #clock: Clock;
  #spent: { at: number; units: number }[] = [];

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  spend(units: number): void {
    this.#spent.push({ at: this.#clock.now(), units });
  }

  /** How long loading has to wait before it may spend this much, in milliseconds. */
  pauseBefore(units: number): number {
    const now = this.#clock.now();
    this.#spent = this.#spent.filter(({ at }) => at > now - MINUTE);
    const total = this.#spent.reduce((sum, entry) => sum + entry.units, 0);
    const [oldest] = this.#spent;
    return oldest && total + units > LOADING_LIMIT ? oldest.at + MINUTE - now : 0;
  }
}

/** Reads and writes one Gmail account. It holds on to the newest 2,000 messages and everything that arrives later. */
export function createGmailAdapter(
  account: Pick<Account, 'id'>,
  send: SendRequest,
  clock: Clock = systemClock,
): MailAdapter {
  const request = createRequester(limitRequests(send, 5), clock);
  const quota = new Quota(clock);
  const localId = (id: string) => `${account.id}/${id}`;
  const gmailId = (id: string) => id.slice(account.id.length + 1);

  async function get<T>(path: string, schema: z.ZodType<T>, units: number): Promise<T> {
    quota.spend(units);
    return readJson(await request(`${API}/${path}`), schema);
  }

  function post(path: string, body: unknown, units: number): Promise<Response> {
    quota.spend(units);
    const headers = { 'Content-Type': 'application/json' };
    return request(`${API}/${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  }

  /** The content of a part as base64. Gmail hands out large ones separately. */
  async function contentOf(messageId: string, { body }: Part): Promise<string> {
    if (!body.attachmentId) return body.data;
    const path = `messages/${messageId}/attachments/${body.attachmentId}`;
    return (await get(path, z.object({ data: z.string() }), UNITS.attachment)).data;
  }

  async function toMessage({
    id,
    threadId,
    labelIds,
    internalDate,
    payload,
  }: z.infer<typeof MessageSchema>): Promise<Message> {
    const sources = new Map<string, Part>();
    const toPart = (part: Part): MimePart => {
      const type = part.mimeType.toLowerCase();
      const partId = part.partId || 'root';
      sources.set(partId, part);
      return {
        id: partId,
        type,
        name: part.filename,
        isAttachment: /^attachment/i.test(headerOf(part, 'content-disposition')),
        contentId: headerOf(part, 'content-id').replace(/^<|>$/g, '') || null,
        size: part.body.size,
        parts: part.parts.map(toPart),
      };
    };
    const picked = pickParts(toPart(payload));
    const texts = new Map(
      await Promise.all(
        textParts(picked).map(async ({ id: partId }) => {
          const source = sources.get(partId)!;
          const charset = /charset="?([^\s";]+)/i.exec(headerOf(source, 'content-type'))?.[1] ?? 'utf-8';
          return [partId, decodeText(fromBase64(await contentOf(id, source)), charset)] as const;
        }),
      ),
    );
    const labels = new Set(labelIds);
    return {
      id: localId(id),
      accountId: account.id,
      threadId: localId(threadId),
      folderId: localId(folderFor(labels)),
      labelIds: labelIds.filter(isUserLabel).map(localId),
      ...readHeaders(payload.headers),
      ...composeContent(picked, (part) => texts.get(part.id) ?? ''),
      sentAt: internalDate,
      read: !labels.has('UNREAD'),
      starred: labels.has('STARRED'),
    };
  }

  async function load({ id, whole }: Cursor['changed'][number]): Promise<Message[]> {
    try {
      const messages = whole
        ? (await get(`threads/${id}?format=full`, ThreadSchema, UNITS.thread)).messages
        : [await get(`messages/${id}?format=full`, MessageSchema, UNITS.message)];
      return await Promise.all(messages.filter(isMail).map(toMessage));
    } catch (error) {
      // It was deleted after Gmail listed it.
      if (isNotFound(error)) return [];
      throw error;
    }
  }

  function page(cursor: Cursor, news: Partial<SyncPage> = {}): SyncPage {
    const more = cursor.changed.length > 0 || cursor.older !== null;
    return { messages: [], removed: [], edits: [], ...news, cursor: JSON.stringify(cursor), more };
  }

  /** Waits a little when the minute's budget is used up. False means: ask again. */
  async function hasRoomFor(units: number): Promise<boolean> {
    const pause = quota.pauseBefore(units);
    if (pause > 0) await clock.sleep(Math.min(pause, LONGEST_PAUSE));
    return pause === 0;
  }

  async function loadChanged(cursor: Cursor): Promise<SyncPage> {
    const batch = cursor.changed.slice(0, CHANGED_BATCH);
    if (!(await hasRoomFor(batch.length * UNITS.thread))) return page(cursor);
    const messages = (await Promise.all(batch.map(load))).flat();
    return page({ ...cursor, changed: cursor.changed.slice(CHANGED_BATCH) }, { messages });
  }

  async function loadOlder(cursor: Cursor, { page: pageToken, count, loaded }: NonNullable<Cursor['older']>) {
    // Conversations cost more than this, but even a batch of nothing else stays below Gmail's own limit.
    if (!(await hasRoomFor(OLDER_BATCH * UNITS.message))) return page(cursor);
    const query = new URLSearchParams({
      maxResults: String(OLDER_BATCH),
      includeSpamTrash: 'true',
      q: '-in:drafts -in:chats',
      ...(pageToken ? { pageToken } : {}),
    });
    const list = await get(`messages?${query}`, MessageListSchema, UNITS.list);
    const threads = new Map<string, boolean>();
    for (const { id, threadId } of list.messages) {
      // A thread is named after its first message. If that is all there is, half the price will do.
      threads.set(threadId, threads.has(threadId) || id !== threadId);
    }
    const found = [...threads].filter(([id]) => !loaded.includes(id)).map(([id, whole]) => ({ id, whole }));
    const messages = (await Promise.all(found.map(load))).flat();
    const total = count + list.messages.length;
    const whole = found.filter((thread) => thread.whole).map(({ id }) => id);
    const older =
      list.nextPageToken && total < OLDER_LIMIT
        ? { page: list.nextPageToken, count: total, loaded: [...whole, ...loaded].slice(0, REMEMBERED) }
        : null;
    return page({ ...cursor, older }, { messages });
  }

  async function readHistory(start: string) {
    const threads = new Map<string, boolean>();
    const removed = new Set<string>();
    /** The labels that changed, by message. */
    const labels = new Map<string, Map<string, boolean>>();
    /** All labels of these messages. Gmail usually sends them along, but doesn't promise to. */
    const complete = new Map<string, readonly string[]>();
    const note = (message: z.infer<typeof ReferenceSchema>, labelIds: readonly string[], on: boolean) => {
      const known = labels.get(message.id) ?? new Map<string, boolean>();
      for (const label of labelIds) known.set(label, on);
      labels.set(message.id, known);
      complete.set(message.id, message.labelIds);
    };
    let history: string;
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({
        startHistoryId: start,
        maxResults: '500',
        ...(pageToken ? { pageToken } : {}),
      });
      const batch = await get(`history?${query}`, HistorySchema, UNITS.history);
      for (const record of batch.history) {
        for (const { message } of record.messagesAdded.filter((entry) => isMail(entry.message))) {
          threads.set(message.threadId, threads.has(message.threadId) || message.id !== message.threadId);
        }
        for (const { message } of record.messagesDeleted) removed.add(message.id);
        for (const { message, labelIds } of record.labelsAdded) {
          note(message, labelIds, true);
          // It may be older than anything stored here, so it has to be loaded.
          if (labelIds.includes('INBOX')) threads.set(message.threadId, true);
        }
        for (const { message, labelIds } of record.labelsRemoved) note(message, labelIds, false);
      }
      history = batch.historyId;
      pageToken = batch.nextPageToken;
    } while (pageToken);

    const collector = new EditCollector();
    for (const [id, state] of labels) {
      const messageId = localId(id);
      for (const [label, on] of state) {
        if (label === 'UNREAD') collector.add({ type: 'read', read: !on }, messageId);
        else if (label === 'STARRED') collector.add({ type: 'star', starred: on }, messageId);
        else if (isUserLabel(label)) collector.add({ type: 'label', labelId: localId(label), on }, messageId);
      }
      if (PLACES.some(([label]) => state.has(label))) {
        // Its other labels say whether the user wrote it, and then it goes back to Sent and not to the Archive.
        const present = new Set(complete.get(id));
        for (const [label, on] of state) {
          if (on) present.add(label);
          else present.delete(label);
        }
        collector.add({ type: 'move', folderId: localId(folderFor(present)) }, messageId);
      }
    }
    return {
      history,
      changed: [...threads].map(([id, whole]) => ({ id, whole })),
      edits: collector.edits,
      removed: [...removed].map((id) => ({ id: localId(id), folderId: null })),
    };
  }

  async function listLabels(): Promise<SyncPage['labels']> {
    const { labels } = await get('labels', LabelListSchema, UNITS.labels);
    return labels
      .filter(({ type }) => type === 'user')
      .map(({ id, name, color }) => ({
        id: localId(id),
        accountId: account.id,
        name,
        color: nearestColor(color?.backgroundColor ?? ''),
      }));
  }

  async function syncFromStart(): Promise<SyncPage> {
    // The bookmark comes first, so that nothing falls between it and the list.
    const { historyId } = await get('profile', z.object({ historyId: z.string() }), UNITS.profile);
    const labels = await listLabels();
    const folders = Object.entries(FOLDER_NAMES).map(([role, name]) => ({
      id: localId(role),
      accountId: account.id,
      name,
      parentId: null,
      role: role as FolderRole,
    }));
    const older = { page: null, count: 0, loaded: [] };
    return { ...(await loadOlder({ history: historyId, changed: [], older }, older)), folders, labels };
  }

  return {
    async sync(saved) {
      if (saved === null) return syncFromStart();
      const cursor = readCursor(saved, CursorSchema);
      if (cursor.changed.length > 0) return loadChanged(cursor);
      try {
        const { history, changed, edits, removed } = await readHistory(cursor.history);
        const next = { ...cursor, history, changed };
        const labels = await listLabels();
        if (changed.length > 0) return { ...(await loadChanged(next)), labels, edits, removed };
        const isQuiet = edits.length + removed.length === 0;
        if (isQuiet && next.older) return { ...(await loadOlder(next, next.older)), labels };
        return page(next, { labels, edits, removed });
      } catch (error) {
        // Gmail remembers changes for about a week, and the place in a list for less than that.
        const isExpired = error instanceof ProviderError && [400, 404].includes(error.status);
        throw isExpired ? new SyncExpiredError() : error;
      }
    },

    async apply(change) {
      const ids = change.messageIds.map(gmailId);
      const edit = labelEdit(change, gmailId);
      try {
        if (ids.length < BATCH_EDITS_FROM) {
          await Promise.all(
            ids.map((id) =>
              post(`messages/${id}/modify`, edit, UNITS.modify).catch((error: unknown) => {
                // Deleted elsewhere. The next sync will say so.
                if (!isNotFound(error)) throw error;
              }),
            ),
          );
        } else {
          for (let start = 0; start < ids.length; start += 1000) {
            const batch = { ids: ids.slice(start, start + 1000), ...edit };
            await post('messages/batchModify', batch, UNITS.batchModify);
          }
        }
      } catch (error) {
        throw error instanceof ProviderError ? new ChangeRejectedError(error.message) : error;
      }
      return {};
    },

    async send(mail) {
      const raw = buildMime(mail, { bcc: true, date: clock.now() });
      const upload = (threadId: string | null) => {
        const boundary = `=_${crypto.randomUUID()}`;
        const body = [
          `--${boundary}`,
          'Content-Type: application/json; charset=UTF-8',
          '',
          JSON.stringify(threadId ? { threadId } : {}),
          `--${boundary}`,
          'Content-Type: message/rfc822',
          '',
          raw,
          `--${boundary}--`,
          '',
        ].join('\r\n');
        const headers = { 'Content-Type': `multipart/related; boundary="${boundary}"` };
        quota.spend(UNITS.send);
        return request(UPLOAD, { method: 'POST', headers, body }, { repeatable: false });
      };
      const thread = mail.threadId === null ? null : gmailId(mail.threadId);
      const response = await upload(thread).catch((error: unknown) => {
        // The conversation was deleted, so the message goes out as a new one.
        if (thread && isNotFound(error)) return upload(null);
        throw error;
      });
      const { id, threadId } = await readJson(response, ReferenceSchema).catch(() => {
        // Gmail has taken it, and only the end of the answer is missing.
        throw new UncertainError();
      });
      try {
        return await toMessage(await get(`messages/${id}?format=full`, MessageSchema, UNITS.message));
      } catch {
        // It was sent. Trouble with reading it back must not look like a failure, or it would be sent twice.
        const own = { id: localId(id), accountId: account.id, folderId: localId('sent') };
        return sentCopy(mail, { ...own, threadId: localId(threadId), sentAt: clock.now() });
      }
    },

    async fetchAttachment(messageId, { id: partId }) {
      const id = gmailId(messageId);
      const { payload } = await get(`messages/${id}?format=full`, MessageSchema, UNITS.message);
      const find = (part: Part): Part | undefined => {
        if ((part.partId || 'root') === partId) return part;
        for (const child of part.parts) {
          const found = find(child);
          if (found) return found;
        }
        return undefined;
      };
      const part = find(payload);
      if (!part) throw new Error('This file is no longer in the message.');
      return toPlainBase64(await contentOf(id, part));
    },
  };
}

function labelEdit(change: MailChange, gmailId: (id: string) => string) {
  const toggle = (label: string, on: boolean) => ({
    addLabelIds: on ? [label] : [],
    removeLabelIds: on ? [] : [label],
  });
  switch (change.type) {
    case 'read':
      return toggle('UNREAD', !change.read);
    case 'star':
      return toggle('STARRED', change.starred);
    case 'label':
      return toggle(gmailId(change.labelId), change.on);
    case 'move': {
      const isTarget = ([, role]: (typeof PLACES)[number]) => role === change.to.role;
      return {
        addLabelIds: PLACES.filter(isTarget).map(([label]) => label),
        removeLabelIds: PLACES.filter((place) => !isTarget(place)).map(([label]) => label),
      };
    }
  }
}

/** Finds out whose account a new sign-in belongs to. */
export async function readGmailIdentity(send: SendRequest, clock: Clock = systemClock): Promise<Identity> {
  const request = createRequester(send, clock);
  const SendAsSchema = z.object({
    sendAs: z.array(
      z.object({
        sendAsEmail: z.string(),
        displayName: z.string().default(''),
        signature: z.string().default(''),
        isPrimary: z.boolean().default(false),
      }),
    ),
  });
  const { sendAs } = await readJson(await request(`${API}/settings/sendAs`), SendAsSchema);
  const primary = sendAs.find(({ isPrimary }) => isPrimary) ?? sendAs[0];
  if (!primary) throw new Error('Google did not say which address this is.');
  return { name: primary.displayName, email: primary.sendAsEmail, signature: primary.signature };
}
