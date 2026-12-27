import type { FolderRole } from '@relaymail/mail-core';
import type { ImapFlow, ListResponse } from 'imapflow';

export interface ImapFolder {
  path: string;
  role: FolderRole;
  name: string;
  /** Path of the folder it is shown in. */
  parent: string | null;
  /** Changes with anything that happens in the folder. Empty when the server can't say. */
  status: string;
  /** False for a folder that has to be made first, and for the one Gmail keeps a second copy of everything in. */
  isRead: boolean;
}

const ROLES: Readonly<Record<string, FolderRole>> = {
  '\\Inbox': 'inbox',
  '\\Sent': 'sent',
  '\\Archive': 'archive',
  '\\Trash': 'trash',
  '\\Junk': 'spam',
};
const NAMES = { inbox: 'Inbox', sent: 'Sent', archive: 'Archive', trash: 'Trash', spam: 'Spam' };
/** The usual names of folders that RelayMail needs. A server that lacks one gets it on first use. */
const USUAL_PATHS = { sent: 'Sent', archive: 'Archive', trash: 'Trash', spam: 'Junk' };

const isFolder = ({ flags }: ListResponse) =>
  ![...flags].some((flag) => /^\\(noselect|nonexistent)$/i.test(flag));

function statusOf({ status }: ListResponse, role: FolderRole): string {
  if (!status?.uidValidity) return '';
  const { uidValidity, uidNext, messages, unseen, highestModseq } = status;
  // Without this last number, a star that was set elsewhere goes unnoticed. The inbox is worth a look then.
  if (role === 'inbox' && !highestModseq) return '';
  return [uidValidity, uidNext, messages, unseen, highestModseq].join(' ');
}

/** Finds the name to show, which leaves out what the folder is in. */
function place(
  path: string,
  delimiter: string,
  custom: ReadonlySet<string>,
): Pick<ImapFolder, 'name' | 'parent'> {
  const steps = delimiter ? path.split(delimiter) : [path];
  for (let length = steps.length - 1; length > 0; length--) {
    const parent = steps.slice(0, length).join(delimiter);
    if (custom.has(parent)) return { parent, name: steps.slice(length).join('/') };
  }
  // Some servers keep every folder inside the inbox.
  const isInInbox = steps.length > 1 && /^inbox$/i.test(steps[0] ?? '');
  return { parent: null, name: steps.slice(isInInbox ? 1 : 0).join('/') };
}

export async function listFolders(client: ImapFlow): Promise<ImapFolder[]> {
  const isGmail = client.capabilities.has('X-GM-EXT-1');
  const roleOf = ({ specialUse }: ListResponse): FolderRole | undefined => {
    // Gmail lists its labels as folders, and a message is in all of them at once.
    if (!specialUse) return isGmail ? undefined : 'custom';
    return isGmail && specialUse === '\\All' ? 'archive' : ROLES[specialUse];
  };
  const statusQuery = { messages: true, uidNext: true, uidValidity: true, unseen: true, highestModseq: true };
  const entries = (await client.list({ statusQuery })).filter(isFolder).flatMap((entry) => {
    const role = roleOf(entry);
    return role ? [{ entry, role }] : [];
  });
  const custom = new Set(entries.filter(({ role }) => role === 'custom').map(({ entry }) => entry.path));
  const folders = entries.map(({ entry, role }): ImapFolder => ({
    path: entry.path,
    role,
    ...(role === 'custom' ? place(entry.path, entry.delimiter, custom) : { name: NAMES[role], parent: null }),
    status: statusOf(entry, role),
    isRead: !(isGmail && role === 'archive'),
  }));

  const prefix = client.namespace?.prefix ?? '';
  for (const role of ['sent', 'archive', 'trash', 'spam'] as const) {
    if (folders.some((folder) => folder.role === role)) continue;
    const path = prefix + USUAL_PATHS[role];
    const existing = folders.find((folder) => folder.path === path);
    const system = { role, name: NAMES[role], parent: null };
    if (existing) Object.assign(existing, system);
    else folders.push({ ...system, path, status: '', isRead: false });
  }
  return folders;
}
