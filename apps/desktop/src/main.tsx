import '@relaymail/ui/styles.css';
import { App } from '@relaymail/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createTauriPlatform } from './platform/tauri-platform';

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');

createRoot(root).render(
  <StrictMode>
    <App platform={createTauriPlatform()} />
  </StrictMode>,
);
