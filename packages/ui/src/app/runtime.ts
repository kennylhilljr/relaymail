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
import { createShortcutHandler } from '../commands/shortcuts';
import { SettingsSchema, useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import { createAccountActions, type AccountActions } from './account-actions';
import { startBackgroundWork } from './background';
import { createComposeActions, type ComposeActions } from './compose-actions';
import { demoFiles, seedDemo } from './demo';
import { createMailActions, type MailActions } from './mail-actions';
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
  actions: MailActions & ComposeActions & PlanActions & AccountActions;
  /** The one keyboard handler. Mail frames pass their key presses on to it. */
  onKeyDown: (event: KeyboardEvent) => void;
}

const SETTINGS_KEY = 'app';

/** Loads the saved settings and saves every later change. Returns a function that loads them again. */
async function connectSettings(engine: MailEngine): Promise<() => void> {
  let saved = '';
  const load = async () => {
    const { data } = SettingsSchema.safeParse(await engine.getSetting(SETTINGS_KEY));
    if (!data) return;
    saved = JSON.stringify(data);
    useSettings.setState(data);
  };
  await load();
  useSettings.subscribe((settings) => {
    const text = JSON.stringify(settings);
    if (text === saved) return;
    saved = text;
    void engine.setSetting(SETTINGS_KEY, settings);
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
  const reloadSettings = await connectSettings(engine);

  // Everything is local, so a read only goes stale when the engine says so.
  const queries = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, networkMode: 'always', retry: false } },
  });
  connectQueries(engine, queries);

  const services: Services = { platform, engine, search: createSearchWorker(), queries };
  const mailActions = createMailActions(services);
  const runtime: Runtime = {
    ...services,
    actions: {
      ...mailActions,
      ...createComposeActions(services),
      ...createPlanActions(services),
      ...createAccountActions(services, mailActions),
    },
    onKeyDown: createShortcutHandler((command) => void command.run(runtime)),
  };

  // In a new browser, the server may already have accounts. Then nobody needs the demo.
  const adopted = runtime.actions.adoptAccounts();
  if (engine.accounts.size === 0) await adopted;
  if (engine.accounts.size === 0) await seedDemo(engine, demoMailbox());
  await preload(engine, queries);
  startIndexing(engine, services.search, () => {
    if (!useUi.getState().indexing) return;
    useUi.setState({ indexing: false });
    // A search made in the meantime may have missed older mail.
    const { view, searchText } = useUi.getState();
    if (view.kind === 'search') void runtime.actions.find(searchText);
  });
  startBackgroundWork(services, reloadSettings);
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
