import '@fontsource-variable/inter';
import '@relaymail/ui/styles.css';
import { App } from '@relaymail/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createWebPlatform } from './platform/web-platform';

// The service worker adds this when it needs the browser to ask for the access password.
if (location.search === '?locked') history.replaceState(null, '', '/');
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Where the browser doesn't want that, the app works too. It only can't open without its server.
  navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');

createRoot(root).render(
  <StrictMode>
    <App platform={createWebPlatform()} />
  </StrictMode>,
);
