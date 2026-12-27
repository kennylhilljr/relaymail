import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Some tests clean very long messages, which takes a while when the computer is busy.
  test: { environment: 'jsdom', testTimeout: 20_000 },
});
