import type { Platform } from '@relaymail/platform';
import { act, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { App } from './app';

it('says what is wrong when the mailbox cannot be opened', async () => {
  // React also reports every error that a boundary catches.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const openStorage = () => Promise.reject(new Error('The disk is full.'));
  await act(async () => {
    render(<App platform={{ kind: 'macos', openStorage } as Partial<Platform> as Platform} />);
    await Promise.resolve();
  });
  expect((await screen.findByRole('alert')).textContent).toContain('The disk is full.');
});
