import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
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

/** The API server reads its port from the same file. */
const { RELAYMAIL_API_PORT } = loadEnv(
  'development',
  fileURLToPath(new URL('../..', import.meta.url)),
  'RELAYMAIL_API_PORT',
);

export default defineConfig({
  plugins: [react(), tailwindcss(), csp],
  build: {
    // The first versions with light-dark(), which the theme is built on.
    target: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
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
