import { expect, it, vi } from 'vitest';
import { log } from './log';

it('keeps control characters away from the terminal, because any website can put them into an address', () => {
  const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  log('request-refused', { path: '/api/\u{1b}]0;hello\u{7}' });
  const line = String(write.mock.calls[0]?.[0]);
  write.mockRestore();
  expect(line).toMatch(/ request-refused path=\/api\/\?]0;hello\?\n$/);
});
