import { createServerAiHost, createServerClaude } from '@relaymail/ai-core';
import { createServerHost, createServerNotes } from '@relaymail/mail-core';
import type { Platform } from '@relaymail/platform';

export function createWebPlatform(): Platform {
  return {
    kind: 'web',
    mail: createServerHost({
      request: (path, init) => fetch(path, init),
      // The sign-in page takes the place of RelayMail and leads back to it.
      open(path) {
        location.assign(path);
        return Promise.resolve();
      },
    }),
    ai: createServerAiHost({
      request: (path, init) => fetch(path, init),
      fetch: (url, init) => fetch(url, init),
      // A browser that forbids storage throws as soon as somebody looks at it.
      storage: {
        getItem: (name) => localStorage.getItem(name),
        setItem: (name, value) => localStorage.setItem(name, value),
      },
    }),
    notes: createServerNotes((path, init) => fetch(path, init)),
    claude: createServerClaude((path, init) => fetch(path, init)),
    openStorage: () => Promise.resolve({ kind: 'indexeddb', name: 'relaymail' }),
    async notify({ title, body }) {
      if (!('Notification' in window)) return;
      if (Notification.permission === 'default') await Notification.requestPermission();
      if (Notification.permission === 'granted') new Notification(title, { body, icon: '/icon.svg' });
    },
    async setUnreadCount(count) {
      document.title = count > 0 ? `(${count}) RelayMail` : 'RelayMail';
      // Only installed web apps have a badge. Elsewhere the title is enough.
      if ('setAppBadge' in navigator) await navigator.setAppBadge(count).catch(() => undefined);
    },
    openExternal(url) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return Promise.resolve();
    },
    saveFile(name, data) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(data);
      link.download = name;
      link.click();
      // The browser has read the address by the next task.
      setTimeout(() => URL.revokeObjectURL(link.href), 0);
      return Promise.resolve();
    },
    // A page has no native menu or global shortcut, so there is nothing to listen to.
    onHostCommand: () => () => undefined,
  };
}
