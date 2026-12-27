import { AiSettingsSchema } from '@relaymail/ai-core';
import {
  createDemoAdapter,
  createDemoMailbox,
  createRemoteAdapter,
  MailEngine,
  openSqliteStore,
  type DemoMailbox,
  type SearchBackend,
} from '@relaymail/mail-core';
import { createSearchWorker, openDexieStore } from '@relaymail/mail-core/browser';
import type { Platform } from '@relaymail/platform';
import { QueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { StoreApi } from 'zustand';
import { createShortcutHandler } from '../commands/shortcuts';
import { useAiSettings } from '../state/ai';
import { SettingsSchema, useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import { createAccountActions, type AccountActions } from './account-actions';
import { createAiActions, type AiActions } from './ai-actions';
import { createAiSetupActions, type AiSetupActions } from './ai-setup-actions';
import { startBackgroundWork } from './background';
import { createClaudeConnection } from './claude-connection';
import { createComposeActions, type ComposeActions } from './compose-actions';
import { demoFiles, seedDemo } from './demo';
import { createMailActions, type MailActions } from './mail-actions';
import { createNoteActions, type NoteActions } from './note-actions';
import { createPlanActions, type PlanActions } from './plan-actions';
import { connectQueries, preload } from './queries';
import { startIndexing } from './search-indexer';

export interface Services {
  platform: Platform;
  engine: MailEngine;
  search: SearchBackend;
  queries: QueryClient;
}

export interface Runtime extends Services {
  actions: MailActions &
    ComposeActions &
    PlanActions &
    NoteActions &
    AccountActions &
    AiSetupActions &
    AiActions;
  /** The one keyboard handler. Mail frames pass their key presses on to it. */
  onKeyDown: (event: KeyboardEvent) => void;
}

/** Loads settings into their store and saves every later change. Returns a function that loads them again. */
async function connectSettings<T>(
  engine: MailEngine,
  key: string,
  schema: z.ZodType<T>,
  store: StoreApi<T>,
): Promise<() => void> {
  let saved = '';
  const load = async () => {
    const { data } = schema.safeParse(await engine.getSetting(key));
    if (!data) return;
    saved = JSON.stringify(data);
    store.setState(data);
  };
  await load();
  store.subscribe((settings) => {
    const text = JSON.stringify(settings);
    if (text === saved) return;
    saved = text;
    void engine.setSetting(key, settings);
  });
  return () => void load();
}

async function start(platform: Platform): Promise<Runtime> {
  const storage = await platform.openStorage();
  const store =
    storage.kind === 'sqlite' ? await openSqliteStore(storage.driver) : openDexieStore(storage.name);
  let mailbox: DemoMailbox | undefined;
  const demoMailbox = () => (mailbox ??= createDemoMailbox({ now: Date.now() }));
  const files = demoFiles(store);
  const engine = await MailEngine.open({
    store,
    adapterFor(account) {
      if (account.provider === 'demo') {
        return createDemoAdapter(account, { mailbox: demoMailbox, files });
      }
      return createRemoteAdapter((operation, input) => platform.mail.call(account.id, operation, input));
    },
  });
  const reloads = await Promise.all([
    connectSettings(engine, 'app', SettingsSchema, useSettings),
    connectSettings(engine, 'ai', AiSettingsSchema, useAiSettings),
  ]);

  // Everything is local, so a read only goes stale when the engine says so.
  const queries = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, networkMode: 'always', retry: false } },
  });
  connectQueries(engine, queries);

  const services: Services = { platform, engine, search: createSearchWorker(), queries };
  const mailActions = createMailActions(services);
  const aiSetupActions = createAiSetupActions(services);
  const runtime: Runtime = {
    ...services,
    actions: {
      ...mailActions,
      ...createComposeActions(services),
      ...createPlanActions(services),
      ...createNoteActions(services, mailActions),
      ...createAccountActions(services, mailActions),
      ...aiSetupActions,
      ...createAiActions(services, aiSetupActions, mailActions),
    },
    onKeyDown: createShortcutHandler((command) => void command.run(runtime)),
  };

  // Nothing waits for this. Until it is known, whoever needs a model asks again.
  void runtime.actions.refreshAi();

  // In a new browser, the server may already have accounts. Then nobody needs the demo.
  const adopted = runtime.actions.adoptAccounts();
  if (engine.accounts.size === 0) await adopted;
  if (engine.accounts.size === 0) await seedDemo(engine, demoMailbox());
  await preload(engine, queries);
  startIndexing(engine, services.search, (isDone) => {
    useUi.setState({ indexing: !isDone });
    void runtime.actions.refreshSearch();
  });
  startBackgroundWork({
    engine,
    platform,
    sortArrivals: (messages) => runtime.actions.sortArrivals(messages),
    serveClaude: () => createClaudeConnection(services, runtime.actions).serve(),
    reloadSettings() {
      for (const reload of reloads) reload();
    },
  });
  return runtime;
}

const started = new WeakMap<Platform, Promise<Runtime>>();

/** Starts the app once per page, however often React asks. */
export function getRuntime(platform: Platform): Promise<Runtime> {
  const known = started.get(platform);
  if (known) return known;
  const runtime = start(platform);
  started.set(platform, runtime);
  return runtime;
}
