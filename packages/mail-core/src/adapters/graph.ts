import { z } from 'zod';
import { picturesIn } from '../pictures';
import type {
  Account,
  Address,
  Attachment,
  Color,
  Folder,
  FolderRole,
  MailChange,
  Message,
  SyncPage,
} from '../schemas';
import { htmlToText } from '../text';
import { fromBase64, toBase64 } from './bytes';
import {
  cleanName,
  EditCollector,
  limitText,
  plainLineEnds,
  readHeaders,
  sentCopy,
  toAttachment,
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
  UnreachableError,
  type Identity,
  type MailAdapter,
} from './types';

export const GRAPH_ORIGIN = 'https://graph.microsoft.com';
/**
 * Where large attachments go. Graph returns the address and calls it opaque, so every host of Outlook will do.
 * Such an address carries its own permission and must not get the sign-in.
 */
export const GRAPH_UPLOAD_ORIGINS = /^https:\/\/([\w-]+\.)+(office|office365|outlook|live)\.com$/;
const API = `${GRAPH_ORIGIN}/v1.0/me`;

/** Without this, a message gets a new id each time it moves. */
const PREFER = 'IdType="ImmutableId"';
const HEADERS = { Prefer: PREFER };
const DELTA_HEADERS = { Prefer: `${PREFER}, odata.maxpagesize=25` };
const YEAR = 365 * 24 * 3_600_000;
const FOLDERS_AT_ONCE = 4;
/** Outlook takes files up to 3 MB in one request. Larger ones go in pieces of less than 4 MB. */
const SMALL_FILE = 3_000_000;
const PIECE = 10 * 320 * 1024;

/** The folders Outlook has names for. Those marked 'skip' hold no mail, or mail that isn't finished. */
const WELL_KNOWN = {
  inbox: 'inbox',
  sentitems: 'sent',
  archive: 'archive',
  deleteditems: 'trash',
  junkemail: 'spam',
  drafts: 'skip',
  outbox: 'skip',
  conversationhistory: 'skip',
  syncissues: 'skip',
} as const;
type WellKnownName = keyof typeof WELL_KNOWN;
/** Folders are read in this order, so the ones people look at first are filled first. */
const ORDER: readonly FolderRole[] = ['inbox', 'sent', 'archive', 'custom', 'trash', 'spam'];

/** Outlook's 25 category colors, preset0 to preset24. The second half are darker versions. */
const PRESETS: readonly Color[] = [
  ...(['red', 'orange', 'orange', 'amber', 'green', 'teal', 'green', 'blue', 'violet', 'pink'] as const),
  ...(['gray', 'gray', 'gray', 'gray', 'gray'] as const),
  ...(['red', 'orange', 'orange', 'amber', 'green', 'teal', 'green', 'blue', 'violet', 'pink'] as const),
];

const RecipientSchema = z.object({
  emailAddress: z.object({ name: z.string().nullish(), address: z.string().nullish() }),
});
type Recipient = z.infer<typeof RecipientSchema>;

const MessageSchema = z.object({
  id: z.string(),
  conversationId: z.string().nullish(),
  subject: z.string().nullish(),
  body: z.object({ contentType: z.string(), content: z.string() }).optional(),
  receivedDateTime: z.string().optional(),
  isRead: z.boolean().optional(),
  isDraft: z.boolean().optional(),
  hasAttachments: z.boolean().optional(),
  flag: z.object({ flagStatus: z.string().optional() }).optional(),
  categories: z.array(z.string()).optional(),
  from: RecipientSchema.nullish(),
  toRecipients: z.array(RecipientSchema).optional(),
  ccRecipients: z.array(RecipientSchema).optional(),
  bccRecipients: z.array(RecipientSchema).optional(),
  replyTo: z.array(RecipientSchema).optional(),
  internetMessageId: z.string().nullish(),
  internetMessageHeaders: z.array(z.object({ name: z.string(), value: z.string() })).nullish(),
});
type GraphMessage = z.infer<typeof MessageSchema>;
const FIELDS = Object.keys(MessageSchema.shape).join(',');

const DeltaSchema = z.object({
  value: z.array(MessageSchema.extend({ '@removed': z.unknown().optional() })),
  '@odata.nextLink': z.string().optional(),
  '@odata.deltaLink': z.string().optional(),
});
const FolderSchema = z.object({
  '@odata.type': z.string().optional(),
  id: z.string(),
  displayName: z.string(),
  parentFolderId: z.string().nullish(),
  childFolderCount: z.number().default(0),
});
const AttachmentSchema = z.object({
  '@odata.type': z.string().optional(),
  id: z.string(),
  name: z.string().nullish(),
  contentType: z.string().nullish(),
  size: z.number().default(0),
  contentId: z.string().nullish(),
});
const CategorySchema = z.object({ displayName: z.string(), color: z.string().default('') });
const IdSchema = z.object({ id: z.string() });

const CursorSchema = z.object({
  /** What each well-known folder is for, by id. */
  special: z.record(z.string(), z.enum(['inbox', 'sent', 'archive', 'trash', 'spam', 'skip'])),
  /** Mail from before this date is left on the server. */
  since: z.string(),
  /** Where each folder's news goes on. Cursors come back from a page, so they can't name other servers. */
  links: z.record(z.string(), z.string().startsWith(`${GRAPH_ORIGIN}/`)),
  /** Folders this round still has to ask. */
  todo: z.array(z.string()),
});
type Cursor = z.infer<typeof CursorSchema>;

const segment = encodeURIComponent;

function toAddress(recipient: Recipient | null | undefined): Address | null {
  const name = cleanName(recipient?.emailAddress.name ?? '');
  const email = cleanName(recipient?.emailAddress.address ?? '');
  return name || email ? { name: name === email ? '' : name, email } : null;
}
const toAddresses = (recipients: readonly Recipient[] = []) =>
  recipients.flatMap((recipient) => toAddress(recipient) ?? []);

/** Reads and writes one Microsoft account through Microsoft Graph. It keeps the mail of the last 12 months. */
export function createGraphAdapter(
  account: Pick<Account, 'id'>,
  send: SendRequest,
  clock: Clock = systemClock,
): MailAdapter {
  // Outlook runs at most four requests per mailbox at once: https://learn.microsoft.com/graph/throttling-limits
  const request = createRequester(limitRequests(send, 4), clock);
  const localId = (id: string) => `${account.id}/${id}`;
  const graphId = (id: string) => id.slice(account.id.length + 1);
  const categoryId = (name: string) => localId(`category/${name}`);

  async function get<T>(url: string, schema: z.ZodType<T>, headers = HEADERS): Promise<T> {
    return readJson(await request(url, { headers }), schema);
  }

  function write(method: string, path: string, body?: unknown, options?: { repeatable: boolean }) {
    const init = body === undefined ? {} : { body: JSON.stringify(body) };
    const headers = { ...HEADERS, 'Content-Type': 'application/json' };
    return request(`${API}/${path}`, { method, headers, ...init }, options);
  }

  async function getAll<T>(path: string, schema: z.ZodType<T>): Promise<T[]> {
    const PageSchema = z.object({ value: z.array(schema), '@odata.nextLink': z.string().optional() });
    const items: T[] = [];
    let url: string | undefined = `${API}/${path}`;
    while (url) {
      const page: z.infer<typeof PageSchema> = await get(url, PageSchema);
      items.push(...page.value);
      url = page['@odata.nextLink'];
    }
    return items;
  }

  const folderNamed = (name: WellKnownName) => get(`${API}/mailFolders/${name}?$select=id`, IdSchema);

  async function findSpecialFolders(names: readonly WellKnownName[]): Promise<Cursor['special']> {
    const special: Cursor['special'] = {};
    const find = async (name: WellKnownName) => {
      try {
        special[(await folderNamed(name)).id] = WELL_KNOWN[name];
      } catch (error) {
        // Not every mailbox has all of them.
        if (!isNotFound(error)) throw error;
      }
    };
    await Promise.all(names.map(find));
    return special;
  }

  async function listFolders(special: Cursor['special']): Promise<Folder[]> {
    const found: z.infer<typeof FolderSchema>[] = [];
    const visit = async (path: string): Promise<void> => {
      const fields = 'id,displayName,parentFolderId,childFolderCount';
      const level = (await getAll(`${path}?$top=100&$select=${fields}`, FolderSchema)).filter(
        (folder) =>
          special[folder.id] !== 'skip' && folder['@odata.type'] !== '#microsoft.graph.mailSearchFolder',
      );
      found.push(...level);
      const parents = level.filter(({ childFolderCount }) => childFolderCount > 0);
      await Promise.all(parents.map(({ id }) => visit(`mailFolders/${segment(id)}/childFolders`)));
    };
    await visit('mailFolders');

    const known = new Set(found.map(({ id }) => id));
    const folders = found.map(({ id, displayName, parentFolderId }): Folder => {
      const role = special[id];
      return {
        id: localId(id),
        accountId: account.id,
        name: displayName,
        parentId: parentFolderId && known.has(parentFolderId) ? localId(parentFolderId) : null,
        role: role === undefined || role === 'skip' ? 'custom' : role,
      };
    });
    // Outlook accepts this name as the target of a move, so archiving works before the folder shows up.
    if (!folders.some(({ role }) => role === 'archive')) {
      folders.push({
        id: localId('archive'),
        accountId: account.id,
        name: 'Archive',
        parentId: null,
        role: 'archive',
      });
    }
    return folders;
  }

  async function listCategories(): Promise<SyncPage['labels']> {
    const categories = await getAll('outlook/masterCategories', CategorySchema);
    return categories.map(({ displayName, color }) => ({
      id: categoryId(displayName),
      accountId: account.id,
      name: displayName,
      color: PRESETS[Number(color.replace('preset', '') || NaN)] ?? 'gray',
    }));
  }

  async function listAttachments(messageId: string, html: string): Promise<Attachment[]> {
    const path = `messages/${segment(messageId)}/attachments`;
    const fields = 'id,name,contentType,size';
    const list = async () => {
      if (!html.includes('cid:')) return getAll(`${path}?$select=${fields}`, AttachmentSchema);
      try {
        const contentId = 'microsoft.graph.fileAttachment/contentId';
        return await getAll(`${path}?$select=${fields},${contentId}`, AttachmentSchema);
      } catch (error) {
        if (!(error instanceof ProviderError) || isNotFound(error)) throw error;
        // That field isn't documented for lists. Without a selection it is there, along with every file's bytes.
        return getAll(path, AttachmentSchema);
      }
    };
    const files = await list().catch((error: unknown) => {
      // The message was deleted in the meantime, which the next sync will say.
      if (isNotFound(error)) return [];
      throw error;
    });
    const shown = picturesIn(html);
    return files.map((file) => {
      const isMessage = file['@odata.type'] === '#microsoft.graph.itemAttachment';
      return toAttachment(
        {
          id: file.id,
          name: (file.name ?? '') + (isMessage && file.name ? '.eml' : ''),
          type: isMessage ? 'message/rfc822' : (file.contentType ?? ''),
          size: file.size,
          contentId: file.contentId?.replace(/^<|>$/g, '') ?? null,
        },
        shown,
      );
    });
  }

  async function toMessage(entry: GraphMessage, folder: string): Promise<Message> {
    const isHtml = entry.body?.contentType.toLowerCase() === 'html';
    const content = limitText(plainLineEnds(entry.body?.content ?? ''), isHtml);
    const html = isHtml ? content : null;
    // An image inside the text doesn't count as an attachment for Outlook.
    const hasFiles = entry.hasAttachments || html?.includes('cid:');
    const { references, bulk } = readHeaders(entry.internetMessageHeaders ?? []);
    return {
      id: localId(entry.id),
      accountId: account.id,
      threadId: localId(entry.conversationId ?? entry.id),
      folderId: localId(folder),
      labelIds: (entry.categories ?? []).map(categoryId),
      from: toAddress(entry.from) ?? { name: 'Unknown sender', email: '' },
      replyTo: toAddresses(entry.replyTo),
      to: toAddresses(entry.toRecipients),
      cc: toAddresses(entry.ccRecipients),
      bcc: toAddresses(entry.bccRecipients),
      subject: cleanName(entry.subject ?? ''),
      text: html === null ? content.trim() : htmlToText(html),
      html,
      sentAt: Date.parse(entry.receivedDateTime ?? '') || clock.now(),
      read: entry.isRead ?? true,
      starred: entry.flag?.flagStatus === 'flagged',
      attachments: hasFiles ? await listAttachments(entry.id, html ?? '') : [],
      messageId: entry.internetMessageId ?? null,
      references,
      bulk,
    };
  }

  /** Returns undefined when the message is gone by now. */
  async function readMessage(id: string): Promise<GraphMessage | undefined> {
    try {
      return await get(`${API}/messages/${segment(id)}?$select=${FIELDS}`, MessageSchema);
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw error;
    }
  }

  /** Returns null when the folder is gone by now. */
  async function readFolder(folder: string, { links, since }: Cursor) {
    const start =
      `${API}/mailFolders/${segment(folder)}/messages/delta?$select=${FIELDS}` +
      `&$filter=receivedDateTime+ge+${since}&$orderby=receivedDateTime+desc`;
    const link = links[folder];
    const page = await get(link ?? start, DeltaSchema, DELTA_HEADERS).catch((error: unknown) => {
      const isExpired =
        error instanceof ProviderError && (error.status === 410 || /syncState|resync/i.test(error.reason));
      if (isExpired && link) throw new SyncExpiredError();
      if (isNotFound(error)) return null;
      throw error;
    });
    if (!page) return null;

    // A message can be listed several times. Later entries win, and may hold no more than what changed.
    const entries = new Map<string, (typeof page.value)[number]>();
    for (const entry of page.value) {
      const known = entries.get(entry.id);
      const isUpdate = known && !known['@removed'] && !entry['@removed'];
      entries.set(entry.id, isUpdate ? { ...known, ...entry } : entry);
    }
    const collector = new EditCollector();
    const removed: SyncPage['removed'] = [];
    const complete: GraphMessage[] = [];
    const partial: string[] = [];
    for (const entry of entries.values()) {
      const { id, isRead, flag } = entry;
      if (entry['@removed']) removed.push({ id: localId(id), folderId: localId(folder) });
      else if (entry.body && entry.receivedDateTime) complete.push(entry);
      else if (Object.keys(entry).every((key) => ['id', 'isRead', 'flag'].includes(key))) {
        if (isRead !== undefined) collector.add({ type: 'read', read: isRead }, localId(id));
        if (flag) collector.add({ type: 'star', starred: flag.flagStatus === 'flagged' }, localId(id));
      } else partial.push(id);
    }
    const reloaded = (await Promise.all(partial.map(readMessage))).filter((entry) => entry !== undefined);
    const finished = [...complete, ...reloaded].filter(({ isDraft }) => !isDraft);
    return {
      folder,
      messages: await Promise.all(finished.map((entry) => toMessage(entry, folder))),
      removed,
      edits: collector.edits,
      next: page['@odata.nextLink'],
      link: page['@odata.nextLink'] ?? page['@odata.deltaLink'] ?? link,
    };
  }

  async function applyTo(id: string, change: MailChange): Promise<void> {
    const path = `messages/${segment(id)}`;
    try {
      switch (change.type) {
        case 'read':
          await write('PATCH', path, { isRead: change.read });
          break;
        case 'star':
          await write('PATCH', path, { flag: { flagStatus: change.starred ? 'flagged' : 'notFlagged' } });
          break;
        case 'label': {
          const name = graphId(change.labelId).slice('category/'.length);
          const { categories = [] } = await get(`${API}/${path}?$select=categories`, MessageSchema);
          const others = categories.filter((category) => category !== name);
          await write('PATCH', path, { categories: change.on ? [...others, name] : others });
          break;
        }
        case 'move':
          await write('POST', `${path}/move`, { destinationId: graphId(change.to.id) });
      }
    } catch (error) {
      // A message that was deleted elsewhere needs no edit. The next sync will say that it is gone.
      if (!isNotFound(error) || (await readMessage(id))) throw error;
    }
  }

  async function addFile(
    draft: string,
    {
      name,
      mimeType,
      contentId,
      base64,
    }: { name: string; mimeType: string; contentId: string | null; base64: string },
  ): Promise<string | undefined> {
    const details = {
      name,
      contentType: mimeType,
      isInline: contentId !== null,
      ...(contentId ? { contentId } : {}),
    };
    if ((base64.length * 3) / 4 < SMALL_FILE) {
      const type = '#microsoft.graph.fileAttachment';
      const file = { '@odata.type': type, ...details, contentBytes: base64 };
      return (await readJson(await write('POST', `${draft}/attachments`, file), IdSchema)).id;
    }
    const bytes = fromBase64(base64);
    const { uploadUrl } = await readJson(
      await write('POST', `${draft}/attachments/createUploadSession`, {
        AttachmentItem: { attachmentType: 'file', size: bytes.length, ...details },
      }),
      z.object({ uploadUrl: z.string() }),
    );
    for (let start = 0; start < bytes.length; start += PIECE) {
      const piece = bytes.subarray(start, start + PIECE);
      const headers = {
        'Content-Type': 'application/octet-stream',
        'Content-Range': `bytes ${start}-${start + piece.length - 1}/${bytes.length}`,
      };
      await request(uploadUrl, { method: 'PUT', headers, body: piece });
    }
    return undefined;
  }

  return {
    async sync(saved) {
      let cursor: Cursor;
      let lists: Pick<SyncPage, 'folders' | 'labels'> = {};
      if (saved === null) {
        const since = new Date(clock.now() - YEAR).toISOString().replace(/\.\d+/, '');
        const names = Object.keys(WELL_KNOWN) as WellKnownName[];
        cursor = { special: await findSpecialFolders(names), since, links: {}, todo: [] };
      } else {
        cursor = readCursor(saved, CursorSchema);
      }
      if (cursor.todo.length === 0) {
        // Outlook makes the archive when something is archived for the first time.
        const hasArchive = Object.values(cursor.special).includes('archive');
        const special = { ...cursor.special, ...(hasArchive ? {} : await findSpecialFolders(['archive'])) };
        const [folders, labels] = await Promise.all([listFolders(special), listCategories()]);
        lists = { folders, labels };
        const inOrder = folders.toSorted((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role));
        const todo = inOrder.map(({ id }) => graphId(id)).filter((id) => id !== 'archive');
        const links = Object.fromEntries(
          todo.flatMap((id) => (cursor.links[id] ? [[id, cursor.links[id]]] : [])),
        );
        cursor = { ...cursor, special, todo, links };
      }
      // The inbox goes alone the first time, so that it appears as soon as possible.
      const batch = cursor.todo.slice(0, saved === null ? 1 : FOLDERS_AT_ONCE);
      const read = await Promise.all(batch.map((folder) => readFolder(folder, cursor)));
      // A folder that is gone is no longer asked for. The next round lists all folders again.
      const pages = read.filter((page) => page !== null);
      const unfinished = pages.filter(({ next }) => next).map(({ folder }) => folder);
      const todo = [...unfinished, ...cursor.todo.slice(batch.length)];
      const links = { ...cursor.links };
      for (const { folder, link } of pages) if (link) links[folder] = link;
      return {
        ...lists,
        messages: pages.flatMap(({ messages }) => messages),
        removed: pages.flatMap(({ removed }) => removed),
        edits: pages.flatMap(({ edits }) => edits),
        cursor: JSON.stringify({ ...cursor, links, todo } satisfies Cursor),
        more: todo.length > 0,
      };
    },

    async apply(change) {
      try {
        await Promise.all(change.messageIds.map((id) => applyTo(graphId(id), change)));
      } catch (error) {
        throw error instanceof ProviderError ? new ChangeRejectedError(error.message) : error;
      }
      return {};
    },

    async send(mail) {
      const { id: sentFolder } = await folderNamed('sentitems');
      // Only a MIME message can carry the headers that keep a reply in its thread, and it may not be large.
      const raw = buildMime({ ...mail, attachments: [] }, { bcc: true, date: clock.now() });
      const headers = { ...HEADERS, 'Content-Type': 'text/plain' };
      const draft = await readJson(
        await request(`${API}/messages`, { method: 'POST', headers, body: btoa(raw) }),
        z.object({ id: z.string(), conversationId: z.string().nullish() }),
      );
      const path = `messages/${segment(draft.id)}`;
      const attachmentIds: string[] = [];
      let isSending = false;
      try {
        for (const file of mail.attachments) attachmentIds.push((await addFile(path, file)) ?? '');
        isSending = true;
        await write('POST', `${path}/send`, undefined, { repeatable: false });
      } catch (error) {
        // The sent copy has the id of the draft, so only delete it when nothing can have been sent.
        const wasRefused = error instanceof ProviderError || error instanceof UnreachableError;
        if (!isSending || wasRefused) await write('DELETE', path).catch(() => undefined);
        throw error;
      }
      const own = { id: localId(draft.id), accountId: account.id, folderId: localId(sentFolder) };
      const threadId = mail.threadId ?? localId(draft.conversationId ?? draft.id);
      return sentCopy(mail, { ...own, threadId, sentAt: clock.now() }, attachmentIds);
    },

    async fetchAttachment(messageId, { id }) {
      const path = `messages/${segment(graphId(messageId))}/attachments/${segment(id)}/$value`;
      const response = await request(`${API}/${path}`, { headers: HEADERS });
      return toBase64(new Uint8Array(await response.arrayBuffer()));
    },
  };
}

/** Finds out whose account a new sign-in belongs to. */
export async function readGraphIdentity(send: SendRequest, clock: Clock = systemClock): Promise<Identity> {
  const UserSchema = z.object({
    displayName: z.string().nullish(),
    mail: z.string().nullish(),
    userPrincipalName: z.string(),
  });
  const response = await createRequester(send, clock)(`${API}?$select=displayName,mail,userPrincipalName`);
  const { displayName, mail, userPrincipalName } = await readJson(response, UserSchema);
  return { name: displayName ?? '', email: mail ?? userPrincipalName, signature: '' };
}
