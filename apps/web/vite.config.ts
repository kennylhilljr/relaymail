import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * Production policy. connect-src has no cloud hosts, so the browser itself stops the page from calling an
 * AI provider directly. Those requests have to go through the API, which enforces Local-Only Mode.
 * Skipped in dev because Vite's React refresh needs an inline script.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  "connect-src 'self' http://localhost:* http://127.0.0.1:*",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const csp: Plugin = {
  name: 'relaymail-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
      injectTo: 'head-prepend',
    },
  ],
};

/** Builds `worker/service-worker.ts` as `sw.js` and tells it which files the build has made. */
const offlineCopy: Plugin = {
  name: 'relaymail-offline-copy',
  apply: 'build',
  buildStart() {
    const id = fileURLToPath(new URL('worker/service-worker.ts', import.meta.url));
    this.emitFile({ type: 'chunk', id, fileName: 'sw.js' });
  },
  async writeBundle({ dir = '' }) {
    const worker = join(dir, 'sw.js');
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    const paths = entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((path) => path !== worker)
      .sort();
    const hash = createHash('sha256');
    for (const path of paths) hash.update(await readFile(path));
    const files = paths.map((path) => `/${relative(dir, path)}`.replace('/index.html', '/'));
    const version = hash.digest('hex').slice(0, 16);
    const head = `const FILES = ${JSON.stringify(files)}, VERSION = ${JSON.stringify(version)};\n`;
    await writeFile(worker, head + (await readFile(worker, 'utf8')));
  },
};

/** The API server reads its port from the same file. */
const { RELAYMAIL_API_PORT } = loadEnv(
  'development',
  fileURLToPath(new URL('../..', import.meta.url)),
  'RELAYMAIL_API_PORT',
);

export default defineConfig({
  plugins: [react(), tailwindcss(), csp, offlineCopy],
  build: {
    // The first versions with light-dark(), which the theme is built on, and AbortSignal.any(), which the AI SDK uses.
    target: ['chrome123', 'edge123', 'firefox124', 'safari17.5'],
    // One big file is fine, because it comes from this computer and is cached. In kB.
    chunkSizeWarningLimit: 2000,
  },
  preview: { port: 4173, strictPort: true },
  server: {
    port: 5173,
    strictPort: true,
    // Without the first, pages on any other port of this computer could read the mail.
    cors: false,
    headers: { 'X-Frame-Options': 'DENY' },
    // The host name is passed on as it is. A server that wasn't started for development refuses this one, so
    // that real accounts don't end up here.
    proxy: { '/api': { target: `http://127.0.0.1:${RELAYMAIL_API_PORT || 7993}`, changeOrigin: false } },
  },
});
