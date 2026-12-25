import type { Folder } from '@relaymail/mail-core';

/**
 * The folders that start a branch in the sidebar. One that sits in the inbox or the archive starts one too,
 * because those two are shown without the folders inside them.
 */
export function branches(custom: readonly Folder[]): Folder[] {
  const ids = new Set(custom.map(({ id }) => id));
  return custom.filter(({ parentId }) => parentId === null || !ids.has(parentId));
}
