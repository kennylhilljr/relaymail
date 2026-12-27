import {
  AiError,
  ApiKeySchema,
  CLOUD_PROVIDERS,
  fromHost,
  listCloudModels,
  LOCAL,
  OllamaUrlSchema,
  PROVIDER_NAMES,
  pullModel,
  readServer,
  type AIProviderConfig,
  type CloudProviderId,
  type ModelLimits,
  type ModelRef,
  type PullProgress,
  type RouteId,
} from '@relaymail/ai-core';
import type { AiHostPolicy, AiProviderId } from '@relaymail/platform';
import { toast } from 'sonner';
import {
  aiState,
  choiceFor,
  describeError,
  toAiError,
  useAi,
  useAiSettings,
  type Choice,
  type ConsentRequest,
  type OllamaStatus,
} from '../state/ai';
import type { Services } from './runtime';

const LOOK_AGAIN_AFTER = 30_000;

/** What went wrong in the host, in words for the user. In the Mac app, Rust rejects with plain text. */
function reasonOf(error: unknown): string {
  const problem = fromHost(error, 'ollama');
  if (problem instanceof AiError) return describeError(problem);
  return problem instanceof Error ? problem.message : String(problem);
}

const without = <T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

function changeProvider(
  id: AiProviderId,
  change: (config: AIProviderConfig) => Partial<AIProviderConfig>,
): void {
  useAiSettings.setState(({ providers }) => ({
    providers: { ...providers, [id]: { ...providers[id], ...change(providers[id]) } },
  }));
}

/** The opt-in for automatic sorting names who gets the mail. It ends when they no longer may. */
function endAutomation(recipient: string): void {
  if (useAiSettings.getState().autoTriage === recipient) useAiSettings.setState({ autoTriage: null });
}

export type AiSetupActions = ReturnType<typeof createAiSetupActions>;

/** Which models there are, who may get mail, and the keys. */
export function createAiSetupActions({ platform: { ai: host } }: Services) {
  /** Goes up with every question to the host and with every change, so that only the latest answer counts. */
  let latest = 0;
  let changing = 0;
  let looking = new AbortController();
  let refreshing: Promise<void> | null = null;
  let refreshedAt = 0;
  const loading = new Set<CloudProviderId>();

  async function readHost(): Promise<void> {
    latest += 1;
    const question = latest;
    const [policy, keys] = await Promise.all([host.getPolicy(), host.keys()]);
    if (question === latest && changing === 0) useAi.setState({ policy, keys });
  }

  /** Changes something in the host, and then reads what it really has. */
  async function change(work: () => Promise<unknown>): Promise<void> {
    latest += 1;
    changing += 1;
    try {
      await work();
    } finally {
      changing -= 1;
      if (changing === 0) await readHost();
    }
  }

  /** Asks Ollama what it has. This takes the place of an earlier question that has no answer yet. */
  async function lookAtOllama(): Promise<void> {
    looking.abort();
    looking = new AbortController();
    const { signal } = looking;
    const { ollamaBaseUrl } = useAi.getState().policy;
    const ollama = await readServer(host, ollamaBaseUrl, signal).then(
      (server): OllamaStatus => ({ status: 'connected', ...server }),
      (error: unknown): OllamaStatus => ({ status: 'unreachable', problem: toAiError(error) }),
    );
    if (!signal.aborted) useAi.setState({ ollama });
  }

  /** Finds out what the host has saved and what Ollama offers. Whoever asks meanwhile waits for the same answer. */
  function refreshAi(): Promise<void> {
    refreshedAt = Date.now();
    refreshing ??= readHost()
      .then(lookAtOllama)
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  // Ollama may have been started or got another model, and another tab may have changed the policy.
  window.addEventListener('focus', () => {
    if (Date.now() - refreshedAt > LOOK_AGAIN_AFTER) void refreshAi();
  });

  /** The change counts here at once. The host keeps it, and checks every request against it on its own. */
  async function changePolicy(patch: Partial<AiHostPolicy>): Promise<void> {
    useAi.setState(({ policy }) => ({ policy: { ...policy, ...patch } }));
    try {
      await change(() => host.setPolicy(patch));
    } catch (error) {
      toast.error(`That could not be saved. ${reasonOf(error)}`);
    }
  }

  /** Returns why a new key was not kept. A wrong one is better found now than with the first summary. */
  async function checkKey(provider: CloudProviderId): Promise<string | null> {
    try {
      const models = await listCloudModels(host, provider);
      useAi.setState(({ cloudModels }) => ({ cloudModels: { ...cloudModels, [provider]: models } }));
    } catch (error) {
      const problem = toAiError(error);
      if (problem.code === 'key-rejected') {
        await change(() => host.removeKey(provider));
        return `${PROVIDER_NAMES[provider]} did not accept this key, so it was not kept.`;
      }
      toast.warning(`The key is saved, but it could not be checked. ${describeError(problem)}`);
    }
    return null;
  }

  /** The model for a kind of work. Ollama may be up since a moment ago, so this looks again before it gives up. */
  async function pickModel(route: RouteId): Promise<Choice> {
    if (useAi.getState().keys !== null) {
      const known = choiceFor(route, aiState());
      if (!(known instanceof AiError)) return known;
    }
    await refreshAi();
    const choice = choiceFor(route, aiState());
    if (choice instanceof AiError) throw choice;
    return choice;
  }

  /** Shows the question and waits for the user. Another question counts as a no to the one before. */
  function askForConsent(request: Omit<ConsentRequest, 'answer'>, signal?: AbortSignal): Promise<boolean> {
    useAi.getState().consent?.answer(false);
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const answer = (isAllowed: boolean) => {
        if (useAi.getState().consent?.answer !== answer) return;
        useAi.setState({ consent: null });
        if (isAllowed) {
          changeProvider(request.ref.provider, ({ consents }) => ({
            consents: { ...consents, [request.recipient]: Date.now() },
          }));
        }
        resolve(isAllowed);
      };
      signal?.addEventListener('abort', () => answer(false), { once: true });
      useAi.setState({ consent: { ...request, answer } });
    });
  }

  return {
    refreshAi,
    pickModel,
    askForConsent,

    setLocalOnly: (localOnly: boolean) => changePolicy({ localOnly }),
    /** For places that don't show whether it is on. */
    toggleLocalOnly() {
      const localOnly = !useAi.getState().policy.localOnly;
      toast(localOnly ? 'Local-Only Mode is on. Nothing goes to a cloud model.' : 'Local-Only Mode is off.');
      return changePolicy({ localOnly });
    },

    /** Returns what is wrong with the address, for the form. */
    async setOllamaUrl(text: string): Promise<string | null> {
      const address = OllamaUrlSchema.safeParse(text);
      if (!address.success) return address.error.issues[0]?.message ?? 'Enter an address.';
      // What is known about the old server says nothing about this one.
      looking.abort();
      useAi.getState().download?.stop();
      useAi.setState({ ollama: { status: 'unknown' } });
      await changePolicy({ ollamaBaseUrl: address.data });
      await lookAtOllama();
      return null;
    },

    /** Returns why the key was not kept, for the form. */
    async saveKey(provider: AiProviderId, text: string): Promise<string | null> {
      const key = ApiKeySchema.safeParse(text);
      if (!key.success) return key.error.issues[0]?.message ?? 'Enter a key.';
      try {
        await change(() => host.saveKey(provider, key.data));
        if (provider !== 'ollama') return await checkKey(provider);
        await lookAtOllama();
        return null;
      } catch (error) {
        return reasonOf(error);
      }
    },

    /** With the key go the consent and the choice of its models. Whoever adds a new key is asked again. */
    async removeKey(provider: AiProviderId) {
      try {
        await change(() => host.removeKey(provider));
      } catch (error) {
        toast.error(`The key was not deleted. ${reasonOf(error)}`);
        return;
      }
      if (provider === 'ollama') return lookAtOllama();
      const keep = (ref: ModelRef | null) => (ref?.provider === provider ? null : ref);
      useAiSettings.setState(({ routes: { triage, summary, writing } }) => ({
        routes: { triage: keep(triage), summary: keep(summary), writing: keep(writing) },
      }));
      changeProvider(provider, () => ({ consents: {} }));
      endAutomation(provider);
      useAi.setState(({ cloudModels }) => ({ cloudModels: without(cloudModels, provider) }));
    },

    /** Asks the providers which models the saved keys can use. Without an answer, the names in the catalog have to do. */
    async loadCloudModels() {
      const { cloudModels, keys, policy } = useAi.getState();
      if (policy.localOnly) return;
      const missing = CLOUD_PROVIDERS.filter(
        (provider) =>
          keys?.saved.includes(provider) && cloudModels[provider] === undefined && !loading.has(provider),
      );
      await Promise.all(
        missing.map(async (provider) => {
          loading.add(provider);
          const models = await listCloudModels(host, provider).catch(() => null);
          loading.delete(provider);
          if (models) useAi.setState((ai) => ({ cloudModels: { ...ai.cloudModels, [provider]: models } }));
        }),
      );
    },

    /** Null lets RelayMail pick an installed model. */
    chooseModel(route: RouteId, ref: ModelRef | null) {
      useAiSettings.setState(({ routes }) => ({ routes: { ...routes, [route]: ref } }));
      const { autoTriage } = useAiSettings.getState();
      if (route !== 'triage' || autoTriage === null) return;
      const choice = choiceFor('triage', aiState());
      if (choice instanceof AiError || (choice.recipient ?? LOCAL) === autoTriage) return;
      endAutomation(autoTriage);
      toast(
        'New mail is no longer sorted automatically, because the new model would send it to somebody else.',
      );
    },

    /** Null goes back to the defaults. */
    setLimits({ provider, model }: ModelRef, limits: ModelLimits | null) {
      changeProvider(provider, (config) => ({
        limits: limits ? { ...config.limits, [model]: limits } : without(config.limits, model),
      }));
    },

    /** The model that finds mail by its meaning. Null leaves that to the words alone. */
    chooseEmbeddingModel: (embeddingModel: string | null) => useAiSettings.setState({ embeddingModel }),

    /** Lets Claude's own apps read mail and the calendar, and write drafts. */
    connectClaude: (claudeConnection: boolean) => useAiSettings.setState({ claudeConnection }),

    withdrawConsent(provider: AiProviderId, recipient: string) {
      changeProvider(provider, ({ consents }) => ({ consents: without(consents, recipient) }));
      endAutomation(recipient);
    },

    /** Somebody who may get mail when the user clicks still has to be allowed to get all new mail. */
    async sortAutomatically(isOn: boolean) {
      useAi.setState({ sortProblem: null });
      if (!isOn) return useAiSettings.setState({ autoTriage: null });
      try {
        const { ref, recipient } = await pickModel('triage');
        if (recipient !== null && !(await askForConsent({ ref, recipient, prompt: null }))) return;
        useAiSettings.setState({ autoTriage: recipient ?? LOCAL });
      } catch (error) {
        toast.error(describeError(toAiError(error)));
      }
    },

    /** Returns whether the model is there now. */
    async downloadModel(text: string): Promise<boolean> {
      const model = text.trim();
      if (model === '' || useAi.getState().download) return false;
      const controller = new AbortController();
      const stop = () => controller.abort();
      const show = (progress: PullProgress) => useAi.setState({ download: { model, progress, stop } });
      show({ status: '', fraction: null });
      const { ollamaBaseUrl } = useAi.getState().policy;
      try {
        for await (const progress of pullModel(host, ollamaBaseUrl, model, controller.signal)) show(progress);
        await lookAtOllama();
        toast.success(`${model} is ready.`);
        return true;
      } catch (error) {
        if (!controller.signal.aborted) {
          toast.error(`${model} was not downloaded. ${describeError(toAiError(error))}`);
        }
        return false;
      } finally {
        useAi.setState({ download: null });
      }
    },
  };
}
