import type { Platform } from '@relaymail/platform';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { App } from './app';

it('says where it is running', () => {
  render(<App platform={{ kind: 'macos' } as Platform} />);
  expect(screen.getByRole('heading', { name: 'RelayMail' })).toBeTruthy();
  expect(screen.getByText('Running on your Mac')).toBeTruthy();
});
