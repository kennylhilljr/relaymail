import { HostError, type CloudProviderId, type ModelRef } from '@relaymail/ai-core';
import { CLOUD_STREAMS, FakeAiHost, FakeOllama } from '@relaymail/ai-core/testing';
import {
  createDemoAdapter,
  createDemoMailbox,
  MailEngine,
  openSqliteStore,
  SearchIndex,
  type Message,
} from '@relaymail/mail-core';
import { createMemoryDriver } from '@relaymail/mail-core/testing';
import type { Platform } from '@relaymail/platform';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import {
  useActionLists,
  useAi,
  useAiSettings,
  useAnswers,
  useReplies,
  useSummaries,
  useWriting,
} from '../state/ai';
import { useUi } from '../state/ui';
import { createAiActions } from './ai-actions';
import { createAiSetupActions } from './ai-setup-actions';
import { createComposeActions } from './compose-actions';
import { demoFiles, seedDemo } from './demo';
import { createMailActions } from './mail-actions';
import type { Services } from './runtime';
import { startIndexing } from './search-indexer';

const CLAUDE: ModelRef = { provider: 'anthropic', model: 'claude-haiku-5-5' };
const STYLE = { tone: 'warm', length: 'short' } as const;

const reset = <T>(store: StoreApi<T>) => store.setState(store.getInitialState(), true);

beforeEach(() => {
  reset(useAi);
  reset(useAiSettings);
  reset(useUi);
  reset(useSummaries);
  reset(useActionLists);
  reset(useReplies);
  reset(useWriting);
  reset(useAnswers);
});

/** An answer that goes on for as long as somebody waits for it. */
const endless = ({ signal }: Request) =>
  new Response(
    new ReadableStream({
      start: (controller) =>
        signal.addEventListener('abort', () => controller.error(signal.reason), { once: true }),
    }),
  );

/** The demo mailbox with every action on top, an Ollama server and cloud providers that note what they get. */
async function start(ollama = new FakeOllama()) {
  const mailbox = createDemoMailbox({ now: Date.now(), threads: 50 });
  const store = await openSqliteStore(createMemoryDriver());
  const files = demoFiles(store);
  const engine = await MailEngine.open({
    store,
    adapterFor: (account) => createDemoAdapter(account, { mailbox: () => mailbox, files }),
  });
  await seedDemo(engine, mailbox);
  const search = new SearchIndex();
  await new Promise<void>((resolve) => startIndexing(engine, search, (isDone) => isDone && resolve()));

  const world = {
    isOllamaUp: true,
    sentToCloud: [] as Request[],
    cloud: (_request: Request): Response => Response.json({ data: [{ id: CLAUDE.model }] }),
  };
  const host = new FakeAiHost(async (request) => {
    if (new URL(request.url).hostname !== 'localhost') {
      // Not a clone. In Node, garbage collection can cut its signal off from the original.
      world.sentToCloud.push(request);
      return world.cloud(request);
    }
    if (!world.isOllamaUp) throw new HostError('unreachable');
    return ollama.handle(request);
  });
  const platform = { ai: host } as Partial<Platform> as Platform;
  const services: Services = { platform, engine, search, queries: new QueryClient() };
  const mail = createMailActions(services);
  const setup = createAiSetupActions(services);
  const actions = {
    ...mail,
    ...createComposeActions(services),
    ...setup,
    ...createAiActions(services, setup, mail),
  };
  const idOf = (subject: string) => engine.threads.find((thread) => thread.subject === subject)!.id;
  return { world, ollama, host, engine, actions, idOf };
}

/** Lets a cloud model write summaries, once the user agrees. */
async function chooseClaude({ world, host, actions }: Awaited<ReturnType<typeof start>>) {
  host.saved.add(CLAUDE.provider);
  await actions.refreshAi();
  actions.chooseModel('summary', CLAUDE);
  const text = JSON.stringify({ points: ['From the cloud.'], decisions: [], actions: [] });
  world.cloud = () => CLOUD_STREAMS[CLAUDE.provider as CloudProviderId](text.slice(0, 20), text.slice(20));
}

const agree = (isAllowed: boolean) =>
  vi.waitFor(() => {
    const { consent } = useAi.getState();
    expect(consent).not.toBeNull();
    consent?.answer(isAllowed);
    return consent!;
  });

it('summarizes a conversation and says which model did it', async () => {
  const { actions, idOf } = await start();
  const id = idOf('Q3 budget: where we landed');
  const seen: (number | undefined)[] = [];
  const stop = useSummaries.subscribe((jobs) => seen.push(jobs[id]?.value?.points.length));
  await actions.summarizeThread(id);
  stop();
  expect(useSummaries.getState()[id]).toMatchObject({
    model: { ref: { provider: 'ollama', model: 'llama3.2:latest' }, recipient: null },
    value: { points: ['It is about Re: Q3 budget: where we landed.', 'Nobody has answered yet.'] },
    isRunning: false,
    error: null,
  });
  // It could be read while it was being written.
  expect(seen).toContain(1);
});

it('says that Ollama is not running, and finds it again without a restart', async () => {
  const { world, actions, idOf } = await start();
  const id = idOf('Q3 budget: where we landed');
  world.isOllamaUp = false;
  await actions.refreshAi();
  expect(useAi.getState().ollama.status).toBe('unreachable');
  await actions.summarizeThread(id);
  expect(useSummaries.getState()[id]).toMatchObject({
    isRunning: false,
    error: { code: 'ollama-unreachable' },
  });
  world.isOllamaUp = true;
  await actions.summarizeThread(id);
  expect(useSummaries.getState()[id]).toMatchObject({ isRunning: false, error: null });
  expect(useAi.getState().ollama.status).toBe('connected');
});

it('keeps the text that is there when the user stops it, but not half a list', async () => {
  const { ollama, actions, idOf } = await start();
  const id = idOf('Q3 budget: where we landed');
  ollama.pause = 20;
  ollama.reply = () => 'One sentence. Another sentence. And one more that nobody waits for.';
  useUi.setState({ activeId: id });
  await actions.reply('reply', undefined, 'Yes, gladly.');
  const { draft } = useUi.getState().composers[0]!;
  const writing = actions.rewriteDraft(draft.id, { tone: 'warm', length: null });
  await vi.waitFor(() => expect(useWriting.getState()[draft.id]?.value).toBeTruthy());
  useWriting.getState()[draft.id]?.stop();
  await writing;
  expect(useWriting.getState()[draft.id]).toMatchObject({ isRunning: false, error: null });
  expect(useWriting.getState()[draft.id]?.value).toMatch(/^One/);

  ollama.reply = () => '{"points":["One sentence.","Another sentence.","And a third one."],"decisions":[],';
  const summary = actions.summarizeThread(id);
  await vi.waitFor(() => expect(useSummaries.getState()[id]?.value?.points[0]).toBe('One sentence.'));
  useSummaries.getState()[id]?.stop();
  await summary;
  expect(useSummaries.getState()).toEqual({});

  // A closed draft takes its text along.
  actions.closeComposer(draft.id);
  expect(useWriting.getState()).toEqual({});
});

it('shows what a cloud provider would get, and sends nothing without a yes', async () => {
  const app = await start();
  const { world, actions, idOf } = app;
  await chooseClaude(app);
  const id = idOf('Q3 budget: where we landed');

  const refused = actions.summarizeThread(id);
  const question = await agree(false);
  await refused;
  expect(question).toMatchObject({ ref: CLAUDE, recipient: 'anthropic' });
  expect(question.prompt?.prompt).toContain('Q3 budget: where we landed');
  expect(world.sentToCloud).toEqual([]);
  expect(useSummaries.getState()).toEqual({});

  const allowed = actions.summarizeThread(id);
  await agree(true);
  await allowed;
  expect(useSummaries.getState()[id]).toMatchObject({
    model: { recipient: 'anthropic' },
    value: { points: ['From the cloud.'] },
  });
  // Nobody is asked twice.
  await actions.summarizeThread(id);
  expect(world.sentToCloud).toHaveLength(2);

  // A key that is taken away takes the permission along.
  await actions.removeKey('anthropic');
  expect(useAiSettings.getState().providers.anthropic.consents).toEqual({});
  expect(useAiSettings.getState().routes.summary).toBeNull();
});

it('stops cloud work when Local-Only Mode is switched on, and does the next one at home', async () => {
  const app = await start();
  const { world, host, ollama, actions, idOf } = app;
  await chooseClaude(app);
  world.cloud = endless;
  const id = idOf('Q3 budget: where we landed');
  const running = actions.summarizeThread(id);
  await agree(true);
  await vi.waitFor(() => expect(world.sentToCloud).toHaveLength(1));
  await actions.setLocalOnly(true);
  await running;
  expect(world.sentToCloud[0]?.signal.aborted).toBe(true);
  expect(useSummaries.getState()).toEqual({});
  expect(host.policy.localOnly).toBe(true);

  await actions.summarizeThread(id);
  expect(useSummaries.getState()[id]).toMatchObject({ model: { recipient: null }, error: null });
  expect(ollama.chats).toHaveLength(1);
  expect(world.sentToCloud).toHaveLength(1);

  // A question that is still on the screen has the answer no.
  for (const ask of [() => actions.summarizeThread(id), () => actions.sortAutomatically(true)]) {
    await actions.setLocalOnly(false);
    useAiSettings.setState(useAiSettings.getInitialState(), true);
    actions.chooseModel('summary', CLAUDE);
    actions.chooseModel('triage', CLAUDE);
    const asking = ask();
    await vi.waitFor(() => expect(useAi.getState().consent).not.toBeNull());
    await actions.setLocalOnly(true);
    expect(useAi.getState().consent).toBeNull();
    await asking;
  }
  expect(useAiSettings.getState().autoTriage).toBeNull();
  expect(world.sentToCloud).toHaveLength(1);
});

it('does not let an older answer of the host undo what the user has just chosen', async () => {
  const { host, actions } = await start();
  let answer = () => {};
  vi.spyOn(host, 'getPolicy').mockImplementationOnce(() => {
    const old = host.policy;
    return new Promise((resolve) => (answer = () => resolve(old)));
  });
  const refresh = actions.refreshAi();
  await actions.setLocalOnly(true);
  answer();
  await refresh;
  expect(useAi.getState().policy.localOnly).toBe(true);

  // Nor one from before the host has heard of the change.
  const save = host.setPolicy.bind(host);
  let arrive = () => {};
  vi.spyOn(host, 'setPolicy').mockImplementationOnce(async (patch) => {
    await new Promise<void>((resolve) => (arrive = resolve));
    return save(patch);
  });
  const change = actions.setLocalOnly(false);
  await actions.refreshAi();
  expect(useAi.getState().policy.localOnly).toBe(false);
  arrive();
  await change;
  expect(useAi.getState().policy.localOnly).toBe(false);
});

it('does not keep a key that the provider rejects', async () => {
  const { world, host, actions } = await start();
  world.cloud = () => Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 });
  expect(await actions.saveKey('anthropic', 'two words')).toMatch(/one long word/);
  expect(await actions.saveKey('anthropic', 'sk-wrong')).toMatch(/did not accept this key/);
  expect([...host.saved]).toEqual([]);
  expect(useAi.getState().keys?.saved).toEqual([]);

  world.cloud = () => Response.json({ data: [{ id: CLAUDE.model }, { id: 'claude-other' }] });
  expect(await actions.saveKey('anthropic', 'sk-right')).toBeNull();
  expect(useAi.getState().keys?.saved).toEqual(['anthropic']);
  expect(useAi.getState().cloudModels.anthropic).toEqual([CLAUDE.model, 'claude-other']);
});

it('sorts new mail only after the user has switched that on, and leaves what they sorted', async () => {
  const app = await start();
  const { world, ollama, host, engine, actions, idOf } = app;
  const arrived = async (subject: string): Promise<Message[]> =>
    (await engine.conversation(idOf(subject))).messages.slice(-1);
  const sortedBy = (subject: string) => engine.thread(idOf(subject))?.sortedBy;

  await actions.sortArrivals(await arrived('Weekly numbers'));
  expect(ollama.chats).toEqual([]);

  await actions.sortAutomatically(true);
  expect(useAiSettings.getState().autoTriage).toBe('local');
  await actions.setFocused(false, [idOf('Lisbon in May?')]);
  await actions.sortArrivals([...(await arrived('Weekly numbers')), ...(await arrived('Lisbon in May?'))]);
  expect(ollama.chats).toHaveLength(1);
  expect(sortedBy('Weekly numbers')).toBe('ai');
  expect(sortedBy('Lisbon in May?')).toBe('user');

  // Agreeing to summaries is not agreeing to have all new mail sent out.
  host.saved.add('anthropic');
  await actions.refreshAi();
  useAiSettings.setState(({ providers }) => ({
    providers: { ...providers, anthropic: { ...providers.anthropic, consents: { anthropic: 1 } } },
  }));
  actions.chooseModel('triage', CLAUDE);
  expect(useAiSettings.getState().autoTriage).toBeNull();
  await actions.sortArrivals(await arrived('Noodles tomorrow?'));
  const switching = actions.sortAutomatically(true);
  expect((await agree(false)).prompt).toBeNull();
  await switching;
  expect(useAiSettings.getState().autoTriage).toBeNull();
  expect(world.sentToCloud).toEqual([]);
});

it('says once that new mail is not being sorted, and why', async () => {
  const { world, engine, actions, idOf } = await start();
  await actions.sortAutomatically(true);
  const { messages } = await engine.conversation(idOf('Weekly numbers'));
  world.isOllamaUp = false;
  await actions.sortArrivals(messages.slice(-1));
  expect(useAi.getState().sortProblem).toMatchObject({ code: 'ollama-unreachable' });
  world.isOllamaUp = true;
  await actions.sortArrivals(messages.slice(-1));
  expect(useAi.getState().sortProblem).toBeNull();
});

it('sorts what is selected in one step that can be undone', async () => {
  const { ollama, engine, actions, idOf } = await start();
  const ids = ['Weekly numbers', 'Noodles tomorrow?'].map(idOf);
  const before = ids.map((id) => engine.thread(id));
  ollama.reply = () => '{"category":"newsletter","focused":false}';
  await actions.sortWithAi(ids);
  expect(ids.map((id) => engine.thread(id))).toMatchObject([
    { category: 'newsletter', focused: false, sortedBy: 'ai' },
    { category: 'newsletter', focused: false, sortedBy: 'ai' },
  ]);
  await useUi.getState().undo?.();
  expect(ids.map((id) => engine.thread(id))).toEqual(before);
});

it('answers a question from the mail that fits, and says when there is none', async () => {
  const { ollama, actions } = await start();
  await actions.askMail('What did Sarah say about the Q3 budget?');
  await actions.askMail('Xylophone zeppelin?');
  const [second, first] = useAi.getState().questions;
  const answers = useAnswers.getState();
  expect(answers[first!.id]?.value).toMatch(/\[1\]/);
  expect(answers[first!.id]?.prompt?.messages[0]?.from.name).toMatch(/^Sarah/);
  expect(answers[second!.id]).toMatchObject({ value: null, isRunning: false, error: null });
  expect(ollama.chats).toHaveLength(1);
  expect(useUi.getState().assistantOpen).toBe(true);
});

it('puts a suggested reply into a new answer, but never over one that exists', async () => {
  const { actions, engine, idOf } = await start();
  const id = idOf('Noodles tomorrow?');
  await actions.suggestAnswers(id);
  const [first, second] = useReplies.getState()[id]!.value!.replies;
  useUi.setState({ activeId: id });
  await actions.reply('reply', undefined, first!.text);
  const { draft } = useUi.getState().composers[0]!;
  expect(draft.html).toContain(first!.text);
  // It has words in it, so it is kept although nobody has typed yet.
  actions.closeComposer(draft.id);
  await vi.waitFor(async () => expect(await engine.store.drafts.get(draft.id)).toBeDefined());
  await actions.reply('reply', undefined, second!.text);
  expect(useUi.getState().composers[0]?.draft.html).toContain(first!.text);
  expect(useUi.getState().composers[0]?.draft.html).not.toContain(second!.text);
});

it('writes an answer from notes with the mail that its recipients have seen', async () => {
  const { ollama, actions, idOf } = await start();
  useUi.setState({ activeId: idOf('Noodles tomorrow?') });
  await actions.reply('reply', undefined, '- yes\n- at one');
  const { draft } = useUi.getState().composers[0]!;
  await actions.writeFromNotes(draft.id, STYLE);
  const prompt = ollama.chats[0]?.messages[1]?.content ?? '';
  expect(prompt).toContain('Notes:\n- yes\n- at one');
  expect(prompt).toContain('subject="Noodles tomorrow?"');
  expect(useWriting.getState()[draft.id]).toMatchObject({ isRunning: false, error: null });

  // Somebody who is added afterwards has not seen that mail.
  expect(await actions.mayUseText(draft.id)).toBe(true);
  const cc = [{ name: 'Bob', email: 'bob@example.net' }];
  useUi.setState(({ composers }) => ({
    composers: composers.map((open) => ({ ...open, draft: { ...open.draft, cc } })),
  }));
  expect(await actions.mayUseText(draft.id)).toBe(false);
});
