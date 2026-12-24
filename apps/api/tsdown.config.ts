import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts'],
  platform: 'node',
  // Workspace packages export TypeScript source, so they have to be bundled in.
  deps: { alwaysBundle: [/^@relaymail\//] },
  dts: false,
});
