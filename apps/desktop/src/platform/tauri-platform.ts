import { createServerClaude } from '@relaymail/ai-core';
import { createServerHost, createServerNotes, type ServerConnection } from '@relaymail/mail-core';
import type { HostCommand, Platform, SqlDriver } from '@relaymail/platform';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { openUrl } from '@tauri-apps/plugin-opener';
import Database from '@tauri-apps/plugin-sql';
import { createTauriAiHost } from './tauri-ai-host';

async function openDatabase(): Promise<SqlDriver> {
  const db = await Database.load('sqlite:relaymail.db');
  return {
    async execute(sql, params = []) {
      await db.execute(sql, [...params]);
    },
    select: <Row>(sql: string, params: readonly unknown[] = []) => db.select<Row[]>(sql, [...params]),
  };
}

/** The page can only reach the RelayMail server on this Mac through Rust. */
const request: ServerConnection['request'] = async (path, { method, body = '' }) => {
  const headers = { path, method };
  return new Response(
    await invoke<ArrayBuffer>('server_request', new TextEncoder().encode(body), { headers }),
  );
};

/** Mail accounts are kept by that server. */
const mail = createServerHost({
  request,
  // The browser shows the result as well, and RelayMail looks for it when the user comes back.
  open: (path) => openUrl(`http://localhost:7993${path}${path.includes('?') ? '&' : '?'}app=1`),
});

export function createTauriPlatform(): Platform {
  return {
    kind: 'macos',
    mail,
    ai: createTauriAiHost(),
    notes: createServerNotes(request),
    claude: createServerClaude(request),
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
