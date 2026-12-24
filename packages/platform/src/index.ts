/**
 * Contracts between the shared UI and the place it runs (browser or Mac app).
 * Types only: no runtime code and no dependencies belong here.
 */

export type AiProviderId = 'google' | 'anthropic' | 'openai' | 'ollama';

export type CredentialName = `ai.${AiProviderId}` | `mail.${string}`;

export interface CredentialStore {
  /** False when the host has nowhere safe to keep secrets, for example an API without a master key. */
  available(): Promise<boolean>;
  /** Says which names have a stored value. The values themselves never come back to the UI. */
  has(names: readonly CredentialName[]): Promise<Record<string, boolean>>;
  set(name: CredentialName, value: string): Promise<void>;
  remove(name: CredentialName): Promise<void>;
}

/** Settings the host needs so that it can enforce them itself, below the UI. */
export interface AiHostPolicy {
  localOnly: boolean;
  ollamaBaseUrl: string;
}

export interface AiTransport {
  /** Sends one request to a provider. The host adds the stored key and re-checks the policy. */
  fetch(provider: AiProviderId, url: string, init?: RequestInit): Promise<Response>;
  getPolicy(): Promise<AiHostPolicy>;
  setPolicy(patch: Partial<AiHostPolicy>): Promise<AiHostPolicy>;
}

export interface SqlDriver {
  execute(sql: string, params?: readonly unknown[]): Promise<void>;
  select<Row>(sql: string, params?: readonly unknown[]): Promise<Row[]>;
}

export type StorageBackend = { kind: 'indexeddb'; name: string } | { kind: 'sqlite'; driver: SqlDriver };

export interface NotificationRequest {
  title: string;
  body: string;
}

/** Something the host asks the UI to do, from a native menu, the menu bar icon or the global shortcut. */
export type HostCommand = 'compose' | 'settings';

export interface Platform {
  readonly kind: 'web' | 'macos';
  openStorage(): Promise<StorageBackend>;
  notify(request: NotificationRequest): Promise<void>;
  setUnreadCount(count: number): Promise<void>;
  openExternal(url: string): Promise<void>;
  /** Puts a file where the user's downloads go. */
  saveFile(name: string, data: Blob): Promise<void>;
  /** Makes native parts such as the sidebar material match the app's theme. Null follows the system. */
  setTheme?(theme: 'light' | 'dark' | null): Promise<void>;
  /** Returns an unsubscribe function. */
  onHostCommand(callback: (command: HostCommand) => void): () => void;
  /** Sets the system-wide compose shortcut, or turns it off with null. Missing where the host has none. */
  setQuickComposeShortcut?(shortcut: string | null): Promise<void>;
}
