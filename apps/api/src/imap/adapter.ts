import {
  ChangeRejectedError,
  FolderRoleSchema,
  newId,
  textToHtml,
  threadKey,
  UnreachableError,
  type Folder,
  type FolderRole,
  type MailAdapter,
  type Message,
  type OutgoingMessage,
  type SyncPage,
} from '@relaymail/mail-core';
import {
  buildMime,
  EditCollector,
  messageIdOf,
  readCursor,
  sentCopy,
  type Clock,
} from '@relaymail/mail-core/providers';
import type { ImapServers } from '@relaymail/platform';
import type { ImapFlow, MailboxObject } from 'imapflow';
import { z } from 'zod';
import { DeliveredError } from '../sent-log';
import { connectImap, ImapConnection, type Network } from './connection';
import { listFolders, type ImapFolder } from './folders';
import { readFile, readMessages, type FoundMessage } from './messages';
import { sendOverSmtp, type Refusal } from './smtp';
import { packUids, unpackUids } from './uids';

/** Messages to load before the page hears about them. */
const PAGE = 50;
const FOLDERS_AT_ONCE = 5;
/** So many of the newest messages are loaded from a folder. All that arrives later is added to them. */
const LIMITS: Readonly<Record<FolderRole, number>> = {
  inbox: 2000,
  sent: 1000,
  archive: 1000,
  custom: 500,
  trash: 200,
  spam: 200,
};
const ORDER: readonly FolderRole[] = ['inbox', 'sent', 'archive', 'custom', 'trash', 'spam'];

/** What is known about a folder. Sets of numbers are written the way IMAP does it, which keeps them short. */
const FolderStateSchema = z.object({
  /** When this changes, all numbers in the folder stand for other messages than before. */
  validity: z.string(),
  /** Messages with lower numbers are too old to be loaded. */
  from: z.number(),
  /** What the server said about the folder before it was last read to the end. */
  status: z.string(),
  uids: z.string(),
  seen: z.string(),
  starred: z.string(),
  /** Messages that still have to be loaded. */
  missing: z.string(),
});
type FolderState = z.infer<typeof FolderStateSchema>;

const TodoSchema = z.object({ path: z.string(), role: FolderRoleSchema, status: z.string() });
type Todo = z.infer<typeof TodoSchema>;

const CursorSchema = z.object({
  folders: z.record(z.string(), FolderStateSchema),
  /** Folders with news. The first one may be read halfway. */
  todo: z.array(TodoSchema),
});
type Cursor = z.infer<typeof CursorSchema>;

/** A folder as it was numbered at the time. */
interface Place {
  path: string;
  validity: string;
}

interface News {
  messages: Message[];
  removed: SyncPage['removed'];
  edits: EditCollector;
}

function toggle(set: Set<number>, uid: number, on: boolean): void {
  if (on) set.add(uid);
  else set.delete(uid);
}

/** The server refused something, and the connection is fine. */
function isRefusal(client: ImapFlow, error: unknown): boolean {
  return (
    client.usable && error instanceof Error && 'responseStatus' in error && error.responseStatus === 'NO'
  );
}

/** The library only says that a command failed. If the connection is still there, the server didn't want it. */
function refused(client: ImapFlow): Error {
  return client.usable
    ? new ChangeRejectedError('The mail server refused this change.')
    : new UnreachableError('The connection to the mail server broke.');
}

/**
 * Opens a folder for one job. Opening it anew each time brings its current numbers, even if somebody deleted the
 * folder and made another one with the same name. Returns null when there is no such folder.
 */
async function inFolder<T>(
  client: ImapFlow,
  path: string,
  { readOnly }: { readOnly: boolean },
  job: (box: MailboxObject) => Promise<T>,
): Promise<T | null> {
  try {
    await client.mailboxOpen(path, { readOnly });
  } catch (error) {
    if (error instanceof Error && 'mailboxMissing' in error) return null;
    throw error;
  }
  return client.mailbox ? job(client.mailbox) : null;
}

export interface ImapAccount {
  id: string;
  servers: ImapServers;
  password: string;
  clock: Clock;
  network: Network;
}

/** Reads an account over IMAP and sends over SMTP. */
export function createImapAdapter({
  id: accountId,
  servers,
  password,
  clock,
  network,
}: ImapAccount): MailAdapter & { close(): void } {
  const connection = new ImapConnection(
    () => connectImap(servers.imap, servers.username, password, network),
    clock,
  );
  const localId = (id: string) => `${accountId}/${id}`;
  const serverId = (id: string) => id.slice(accountId.length + 1);
  const idOf = ({ path, validity }: Place, uid: number) => localId(`${validity}/${uid}/${path}`);
  /** A sent copy whose number isn't known yet. No server uses 0. */
  const standInId = (messageId: string) => localId(`0/0/${messageId}`);

  function locate(id: string): Place & { uid: number } {
    const [, validity, uid, path] = /^(\d+)\/(\d+)\/(.+)$/s.exec(serverId(id)) ?? [];
    if (!validity || !uid || !path) throw new ChangeRejectedError('This message is not from this account.');
    return { validity, uid: Number(uid), path };
  }

  function toMessage({ uid, ...found }: FoundMessage, place: Place): Message {
    const id = idOf(place, uid);
    return {
      ...found,
      id,
      accountId,
      threadId: localId(threadKey({ ...found, id: serverId(id) })),
      folderId: localId(place.path),
      labelIds: [],
      sentAt: found.sentAt || clock.now(),
    };
  }

  const toFolder = ({ path, role, name, parent }: ImapFolder): Folder => ({
    id: localId(path),
    accountId,
    name,
    parentId: parent === null ? null : localId(parent),
    role,
  });

  let sentPath = 'Sent';
  async function readFolderList(client: ImapFlow): Promise<ImapFolder[]> {
    const folders = await listFolders(client);
    sentPath = folders.find(({ role }) => role === 'sent')?.path ?? sentPath;
    return folders;
  }

  /** Finds out what changed in the open folder. The messages that are new here go on the list of missing ones. */
  async function compare(
    client: ImapFlow,
    { exists, uidNext }: MailboxObject,
    { path, role }: Todo,
    { known, validity }: { known: FolderState | undefined; validity: string },
    news: News,
  ): Promise<FolderState> {
    const place = { path, validity };
    const uids = unpackUids(known?.uids ?? '');
    const seen = unpackUids(known?.seen ?? '');
    const starred = unpackUids(known?.starred ?? '');

    // The first time, only the last messages are listed. Their numbers aren't known, but their places are.
    const range = known ? `${known.from}:*` : `${Math.max(1, exists - LIMITS[role] + 1)}:*`;
    const listed =
      exists > 0
        ? await client.fetchAll(range, { uid: true, flags: true }, { uid: known !== undefined })
        : [];
    const lowest = listed.reduce((least, { uid }) => Math.min(least, uid), uidNext);
    const from = known?.from ?? (exists > LIMITS[role] ? lowest : 1);
    const present = new Map<number, ReadonlySet<string>>();
    for (const { uid, flags } of listed) {
      // A server always lists the last message, even if its number is lower. Deleted ones are only waiting to go.
      if (uid >= from && flags && !flags.has('\\Deleted')) present.set(uid, flags);
    }

    for (const uid of uids) {
      if (present.has(uid)) continue;
      for (const set of [uids, seen, starred]) set.delete(uid);
      news.removed.push({ id: idOf(place, uid), folderId: null });
    }
    const missing = new Set<number>();
    for (const [uid, flags] of present) {
      if (!uids.has(uid)) {
        missing.add(uid);
        continue;
      }
      const isRead = flags.has('\\Seen');
      const isStarred = flags.has('\\Flagged');
      if (isRead !== seen.has(uid)) news.edits.add({ type: 'read', read: isRead }, idOf(place, uid));
      if (isStarred !== starred.has(uid)) {
        news.edits.add({ type: 'star', starred: isStarred }, idOf(place, uid));
      }
      toggle(seen, uid, isRead);
      toggle(starred, uid, isStarred);
    }
    return {
      validity,
      from,
      status: '',
      uids: packUids(uids),
      seen: packUids(seen),
      starred: packUids(starred),
      missing: packUids(missing),
    };
  }

  /** Loads the newest of the missing messages. */
  async function loadMissing(
    client: ImapFlow,
    { path, role, status }: Todo,
    state: FolderState,
    news: News,
  ): Promise<FolderState> {
    const missing = unpackUids(state.missing);
    const batch = [...missing].sort((a, b) => b - a).slice(0, PAGE - news.messages.length);
    // One that isn't there any more is gone from the list as well, so that it can't hold up the others.
    for (const uid of batch) missing.delete(uid);
    const uids = unpackUids(state.uids);
    const seen = unpackUids(state.seen);
    const starred = unpackUids(state.starred);
    for (const found of await readMessages(client, batch)) {
      const message = toMessage(found, { path, validity: state.validity });
      news.messages.push(message);
      if (role === 'sent' && message.messageId) {
        news.removed.push({ id: standInId(message.messageId), folderId: null });
      }
      uids.add(found.uid);
      toggle(seen, found.uid, found.read);
      toggle(starred, found.uid, found.starred);
    }
    return {
      ...state,
      status: missing.size === 0 ? status : '',
      uids: packUids(uids),
      seen: packUids(seen),
      starred: packUids(starred),
      missing: packUids(missing),
    };
  }

  /** Brings one folder up to date, or as far as one page goes. Null when the folder is gone. */
  function readFolder(
    client: ImapFlow,
    todo: Todo,
    saved: FolderState | undefined,
    news: News,
  ): Promise<FolderState | null> {
    return inFolder(client, todo.path, { readOnly: true }, async (box) => {
      const validity = String(box.uidValidity);
      let known = saved;
      if (known && known.validity !== validity) {
        const place = { path: todo.path, validity: known.validity };
        for (const uid of unpackUids(known.uids)) {
          news.removed.push({ id: idOf(place, uid), folderId: null });
        }
        known = undefined;
      }
      const isHalfway = known && known.missing !== '';
      const state = isHalfway && known ? known : await compare(client, box, todo, { known, validity }, news);
      return loadMissing(client, todo, state, news);
    });
  }

  async function move(client: ImapFlow, place: Place, uids: number[], to: Folder) {
    const target = serverId(to.id);
    if (target === place.path) return {};
    const attempt = () => client.messageMove(packUids(uids), target, { uid: true });
    let moved = await attempt();
    if (!moved && client.usable && to.role !== 'custom') {
      // The archive, for one, is only made when something goes there for the first time.
      await client.mailboxCreate(target).catch(() => undefined);
      moved = await attempt();
    }
    if (!moved) throw refused(client);
    const destination = { path: target, validity: String(moved.uidValidity) };
    const numbers = [...(moved.uidMap ?? [])];
    return Object.fromEntries(numbers.map(([from, uid]) => [idOf(place, from), idOf(destination, uid)]));
  }

  async function setFlag(client: ImapFlow, uids: number[], flag: string, on: boolean): Promise<void> {
    const range = packUids(uids);
    const isDone = on
      ? await client.messageFlagsAdd(range, [flag], { uid: true })
      : await client.messageFlagsRemove(range, [flag], { uid: true });
    if (!isDone) throw refused(client);
  }

  /** Makes sure that the message is in the Sent folder, and returns it as the next sync will. */
  async function keepCopy(client: ImapFlow, mail: OutgoingMessage, sentAt: number): Promise<Message | null> {
    await readFolderList(client);
    const path = sentPath;
    const findCopy = () =>
      inFolder(client, path, { readOnly: true }, async (box) => {
        const header = { 'message-id': messageIdOf(mail) };
        const uids = (await client.search({ header }, { uid: true })) || [];
        const [found] = await readMessages(client, uids.slice(-1));
        return found ? toMessage(found, { path, validity: String(box.uidValidity) }) : null;
      });
    const copy = await findCopy();
    // Gmail keeps what goes through its own server. A second copy would show up twice.
    if (copy || client.capabilities.has('X-GM-EXT-1')) return copy;

    const raw = buildMime(mail, { bcc: true, date: sentAt });
    const store = () => client.append(path, raw, ['\\Seen'], new Date(sentAt));
    await store().catch(async () => {
      await client.mailboxCreate(path);
      await store();
    });
    return findCopy();
  }

  /** Everyone else got the message, so it didn't fail. The news comes as mail, the way servers do it. */
  async function reportRefused(
    mail: OutgoingMessage,
    list: readonly Refusal[],
    copy: Message,
  ): Promise<void> {
    const lines = list.map(({ address, reason }) => `${address}: ${reason}`).join('\n');
    const text = `The mail server did not accept your message for:\n\n${lines}\n\nIt went out to everyone else.`;
    const notice = {
      id: newId(),
      from: { name: 'RelayMail', email: `mailer-daemon@${mail.from.email.split('@')[1]}` },
      to: [mail.from],
      cc: [],
      bcc: [],
      subject: `Not delivered: ${mail.subject}`,
      text,
      html: textToHtml(text),
      attachments: [],
      threadId: null,
      inReplyTo: messageIdOf(mail),
      references: [...mail.references, messageIdOf(mail)],
    };
    const raw = buildMime(notice, { bcc: false, date: copy.sentAt });
    await connection
      .run((client) => client.append('INBOX', raw, [], new Date(copy.sentAt)))
      .catch(() => {
        const addresses = list.map(({ address }) => address).join(', ');
        const text = `Everyone except ${addresses} got this message. Write to them again on their own.`;
        throw new DeliveredError(text, copy);
      });
  }

  return {
    async sync(saved) {
      const cursor: Cursor = saved === null ? { folders: {}, todo: [] } : readCursor(saved, CursorSchema);
      return connection.run(async (client) => {
        const states = new Map(Object.entries(cursor.folders));
        let { todo } = cursor;
        let folders: Folder[] | undefined;
        if (todo.length === 0) {
          const found = await readFolderList(client);
          folders = found.map(toFolder);
          const readable = found.filter(({ isRead }) => isRead);
          const paths = new Set(readable.map(({ path }) => path));
          for (const path of states.keys()) if (!paths.has(path)) states.delete(path);
          todo = readable
            .filter(({ path, status }) => !status || states.get(path)?.status !== status)
            .sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role))
            .map(({ path, role, status }) => ({ path, role, status }));
        }
        const news: News = { messages: [], removed: [], edits: new EditCollector() };
        for (let count = 0; count < FOLDERS_AT_ONCE && news.messages.length < PAGE; count++) {
          const [next, ...rest] = todo;
          if (!next) break;
          try {
            const state = await readFolder(client, next, states.get(next.path), news);
            if (state) states.set(next.path, state);
            else states.delete(next.path);
            if (!state?.missing) todo = rest;
          } catch (error) {
            // One folder that nobody may open must not keep new mail out. It gets another try in the next round.
            if (next.role === 'inbox' || !isRefusal(client, error)) throw error;
            todo = rest;
          }
        }
        return {
          ...(folders ? { folders } : {}),
          messages: news.messages,
          removed: news.removed,
          edits: news.edits.edits,
          cursor: JSON.stringify({ folders: Object.fromEntries(states), todo } satisfies Cursor),
          more: todo.length > 0,
        };
      });
    },

    async apply(change) {
      if (change.type === 'label') throw new ChangeRejectedError('This account has no labels.');
      const groups = new Map<string, { place: Place; uids: number[] }>();
      for (const { uid, ...place } of change.messageIds.map(locate)) {
        const key = JSON.stringify(place);
        groups.set(key, { place, uids: [...(groups.get(key)?.uids ?? []), uid] });
      }
      return connection.run(async (client) => {
        const newIds: Record<string, string> = {};
        for (const { place, uids } of groups.values()) {
          await inFolder(client, place.path, { readOnly: false }, async (box) => {
            // The folder was numbered anew. The next sync brings its messages back under their new ids.
            if (String(box.uidValidity) !== place.validity) return;
            if (change.type === 'move') Object.assign(newIds, await move(client, place, uids, change.to));
            else if (change.type === 'read') await setFlag(client, uids, '\\Seen', change.read);
            else await setFlag(client, uids, '\\Flagged', change.starred);
          });
        }
        return newIds;
      });
    },

    async send(mail) {
      // Mail servers keep times in whole seconds.
      const sentAt = Math.floor(clock.now() / 1000) * 1000;
      const to = [...new Set([...mail.to, ...mail.cc, ...mail.bcc].map(({ email }) => email))];
      const raw = buildMime(mail, { bcc: false, date: sentAt });
      const refusals = await sendOverSmtp(servers, password, network, { from: mail.from.email, to, raw });
      // It is on its way. Trouble with the copy must not look as if the message had stayed here.
      const stored = await connection.run((client) => keepCopy(client, mail, sentAt)).catch(() => null);
      const messageId = messageIdOf(mail);
      const threadId = localId(threadKey({ id: '', messageId, references: mail.references }));
      const place = { id: standInId(messageId), accountId, threadId, folderId: localId(sentPath), sentAt };
      const copy = stored ?? sentCopy(mail, place);
      if (refusals.length > 0) await reportRefused(mail, refusals, copy);
      return copy;
    },

    async fetchAttachment(messageId, { id: part }) {
      const { uid, path, validity } = locate(messageId);
      const file = await connection.run((client) =>
        inFolder(client, path, { readOnly: true }, async (box) =>
          String(box.uidValidity) === validity ? readFile(client, uid, part) : null,
        ),
      );
      if (!file) throw new Error('This file is no longer on the mail server.');
      return file.toString('base64');
    },

    close: () => connection.close(),
  };
}
