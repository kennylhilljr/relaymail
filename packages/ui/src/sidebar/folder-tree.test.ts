import type { Folder } from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import { branches } from './folder-tree';

const folder = (id: string, parentId: string | null): Folder => ({
  id,
  accountId: 'work',
  name: id,
  parentId,
  role: 'custom',
});

it('shows a folder that sits in the inbox', () => {
  const custom = [folder('projects', null), folder('atlas', 'projects'), folder('receipts', 'inbox')];
  expect(branches(custom).map(({ id }) => id)).toEqual(['projects', 'receipts']);
});
