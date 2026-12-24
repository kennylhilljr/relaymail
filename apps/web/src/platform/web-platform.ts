import type { Platform } from '@relaymail/platform';

export function createWebPlatform(): Platform {
  return {
    kind: 'web',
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
    // A page has no native menu or global shortcut, so there is nothing to listen to.
    onHostCommand: () => () => undefined,
  };
}
