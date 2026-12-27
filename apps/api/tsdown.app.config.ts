import { defineConfig } from 'tsdown';

/** The server inside the Mac app, which has no node_modules next to it. */
export default defineConfig({
  entry: ['src/index.ts'],
  platform: 'node',
  outDir: 'dist-app',
  deps: { alwaysBundle: [/./], onlyBundle: false },
  dts: false,
});
