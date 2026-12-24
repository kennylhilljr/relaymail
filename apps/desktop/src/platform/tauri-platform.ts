import type { HostCommand, Platform, SqlDriver } from '@relaymail/platform';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { openUrl } from '@tauri-apps/plugin-opener';
import Database from '@tauri-apps/plugin-sql';

async function openDatabase(): Promise<SqlDriver> {
  const db = await Database.load('sqlite:relaymail.db');
  return {
    async execute(sql, params = []) {
      await db.execute(sql, [...params]);
    },
    select: <Row>(sql: string, params: readonly unknown[] = []) => db.select<Row[]>(sql, [...params]),
  };
}

export function createTauriPlatform(): Platform {
  return {
    kind: 'macos',
    openStorage: async () => ({ kind: 'sqlite', driver: await openDatabase() }),
    async notify(request) {
      const granted = (await isPermissionGranted()) || (await requestPermission()) === 'granted';
      if (granted) sendNotification(request);
    },
    setUnreadCount: (count) => invoke('set_unread_count', { count }),
    openExternal: (url) => openUrl(url),
    async saveFile(name, data) {
      // Headers hold plain ASCII only.
      const headers = { 'file-name': encodeURIComponent(name) };
      await invoke('save_file', await data.arrayBuffer(), { headers });
    },
    setTheme: (theme) => getCurrentWindow().setTheme(theme),
    onHostCommand(callback) {
      const listening = listen<HostCommand>('host-command', (event) => callback(event.payload));
      return () => void listening.then((stop) => stop());
    },
    setQuickComposeShortcut: (shortcut) => invoke('set_quick_compose_shortcut', { shortcut }),
  };
}
