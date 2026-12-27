/** The parts that need a browser: IndexedDB and a web worker. Import them from '@relaymail/mail-core/browser'. */
export { openDexieStore } from './store/dexie-store';
export { createSearchWorker } from './search/worker-client';
