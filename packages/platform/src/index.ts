/**
 * Contracts between the shared UI and the place it runs (browser or Mac app).
 * Types only: no runtime code and no dependencies belong here.
 */

export type AiProviderId = 'google' | 'anthropic' | 'openai' | 'ollama';

/** Settings the host needs so that it can enforce them itself, below the UI. */
export interface AiHostPolicy {
  localOnly: boolean;
  ollamaBaseUrl: string;
}

/** Why a request got no answer. `no-host`: only the RelayMail server could send it, and that can't be reached. */
export type HostErrorCode = 'local-only' | 'not-allowed' | 'no-key' | 'unreachable' | 'no-host';

export interface AiKeys {
  /** Why there is nowhere to keep a key, with the same meaning as in `MailHostStatus`. */
  problem: MailHostStatus['problem'];
  /** The providers that have a key. The keys themselves never come back to the UI. */
  saved: readonly AiProviderId[];
}

/** Sends requests to AI providers for the UI and keeps the keys for that. */
export interface AiHost {
  /**
   * Sends one request after checking the policy itself, and adds the key. Rejects with an error that has a
   * `HostErrorCode` in `code`.
   */
  fetch(provider: AiProviderId, url: string, init?: RequestInit): Promise<Response>;
  getPolicy(): Promise<AiHostPolicy>;
  setPolicy(patch: Partial<AiHostPolicy>): Promise<AiHostPolicy>;
  keys(): Promise<AiKeys>;
  /** For Ollama this is the token of a server that asks for one. */
  saveKey(provider: AiProviderId, key: string): Promise<void>;
  removeKey(provider: AiProviderId): Promise<void>;
}

/** Providers that sign people in on their own page. */
export type SignInProvider = 'gmail' | 'microsoft';

export interface MailServer {
  host: string;
  port: number;
  /** `tls` is encrypted from the start, `starttls` from right after the greeting. */
  security: 'tls' | 'starttls' | 'none';
}

export interface ImapServers {
  username: string;
  imap: MailServer;
  smtp: MailServer;
}

/** What the user fills in to add an account with a password. */
export interface ImapSettings extends ImapServers {
  name: string;
  email: string;
  password: string;
}

/** An account the host is signed in to. Its password or token never leaves the host. */
export interface HostAccount {
  id: string;
  provider: SignInProvider | 'imap';
  name: string;
  email: string;
  /** HTML, or an empty string. */
  signature: string;
  /** Only for IMAP, so that the form can be filled in again. */
  servers: ImapServers | null;
}

export interface MailHostStatus {
  /**
   * `offline`: it can't be reached. `locked`: it wants its access password, which only a browser can ask for.
   * `no-storage`: it has no master key, so it can't keep a sign-in.
   */
  problem: 'offline' | 'locked' | 'no-storage' | null;
  /** The providers it has a client ID for. */
  signIns: readonly SignInProvider[];
  /** Where providers send the browser back to, without the path. Null while the host can't be reached. */
  callbackUrl: string | null;
  /** There is an Outlook on the user's own Mac whose accounts it can look up. */
  hasOutlook: boolean;
}

/** An account that Outlook has. Its password and sign-in stay there. */
export interface OutlookAccount {
  email: string;
  provider: SignInProvider | 'imap';
}

/** What the user gets from Google or Microsoft for registering RelayMail there. */
export interface ClientSettings {
  clientId: string;
  /** Null when the provider gave none. */
  clientSecret: string | null;
}

/** Talks to mail servers for the UI and keeps the passwords and tokens for that. */
export interface MailHost {
  status(): Promise<MailHostStatus>;
  accounts(): Promise<HostAccount[]>;
  /** Makes a provider's sign-in page work. The secret never comes back out of the host. */
  setUpSignIn(provider: SignInProvider, client: ClientSettings): Promise<void>;
  /** Opens the provider's sign-in page. Name an account by its id to sign in to it again, or by address to add it. */
  signIn(provider: SignInProvider, account?: string): Promise<void>;
  /** macOS may ask the user whether that is allowed. */
  outlookAccounts(): Promise<OutlookAccount[]>;
  addImap(settings: ImapSettings): Promise<HostAccount>;
  /** Forgets the sign-in. Mail on the provider's side is not touched. */
  remove(accountId: string): Promise<void>;
  /** Runs one operation of a mail adapter and returns the answer as it came. */
  call(accountId: string, operation: string, input: unknown): Promise<unknown>;
}

/** A note in the Notes app, as the list shows it. */
export interface AppleNote {
  id: string;
  title: string;
  folder: string;
  account: string;
  modifiedAt: number;
  locked: boolean;
}

export interface AppleNoteText {
  id: string;
  /** The first line is the title. */
  text: string;
  modifiedAt: number;
  /** Why it can only be changed in Notes: it has a password, or more in it than plain text. */
  readOnly: 'locked' | 'formatted' | null;
}

/** The Apple Notes of the Mac that the RelayMail server runs on. They reach the user's iPhone through iCloud. */
export interface NotesHost {
  list(): Promise<AppleNote[]>;
  read(id: string): Promise<AppleNoteText>;
  create(text: string): Promise<AppleNoteText>;
  /** `base` is the text that was changed. When the note no longer says that, it rejects with a `ChangeRejectedError`. */
  update(id: string, text: string, base: string): Promise<AppleNoteText>;
  /** Notes keeps it under "Recently Deleted" for a while. */
  remove(id: string): Promise<void>;
  /** Opens it in the Notes app. */
  show(id: string): Promise<void>;
}

/** Something that one of Claude's own apps wants to know. */
export interface ClaudeRequest {
  id: string;
  tool: 'search_mail' | 'read_conversation' | 'list_calendar' | 'save_draft';
  input: unknown;
}

export interface ClaudeAnswer {
  text: string;
  isError: boolean;
}

/** The program that Claude's apps have to start to reach RelayMail. */
export interface ClaudeSetup {
  command: string;
  args: string[];
}

/** Brings questions from Claude Desktop and Claude Code to the UI, which has the mail. */
export interface ClaudeHost {
  /** Waits a while for a question. Null when there was none. */
  next(): Promise<ClaudeRequest | null>;
  answer(id: string, answer: ClaudeAnswer): Promise<void>;
  /** Null when RelayMail runs on another computer than Claude. */
  setup(): Promise<ClaudeSetup | null>;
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
  readonly mail: MailHost;
  readonly ai: AiHost;
  readonly notes: NotesHost;
  readonly claude: ClaudeHost;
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
