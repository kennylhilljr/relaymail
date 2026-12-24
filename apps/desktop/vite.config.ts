import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The demo pictures and theme.js are the same in both apps.
  publicDir: '../web/public',
  // Keeps Rust compiler errors on screen during `tauri dev`.
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'safari17.5' },
});
