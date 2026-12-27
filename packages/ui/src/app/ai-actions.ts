import {
  AiError,
  answerQuestion,
  blockFor,
  embedderFor,
  findActions,
  findSources,
  limitsIn,
  mailForAnswer,
  readQuestion,
  rewriteText,
  ROUTE_OF,
  runTask,
  sortMessage,
  suggestReplies,
  summarize,
  writeDraft,
  type AiErrorCode,
  type Answer,
  type Asker,
  type Length,
  type RunOptions,
  type Style,
  type Task,
  type TaskId,
  type Tone,
  type Triage,
} from '@relaymail/ai-core';
import { isDiscarded, isInInbox, newId, type Draft, type Message } from '@relaymail/mail-core';
import { toast } from 'sonner';
import { textOfDraft } from '../composer/draft-text';
import { replyDraft } from '../composer/new-draft';
import { CATEGORY_NAMES } from '../lib/format';
import {
  aiState,
  choiceFor,
  closeJob,
  describeError,
  toAiError,
  useActionLists,
  useAi,
  useAiSettings,
  useAnswers,
  useReplies,
  useSummaries,
  useWriting,
  type AskedQuestion,
  type CardKind,
  type Choice,
  type Job,
  type JobStore,
} from '../state/ai';
import { useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import type { AiSetupActions } from './ai-setup-actions';
import { targetIds, type MailActions } from './mail-actions';
import type { Services } from './runtime';

/** Problems with one message. The next one can still work out. */
const ABOUT_ONE: ReadonlySet<AiErrorCode> = new Set(['too-long', 'cut-off', 'refused', 'bad-output']);

export type AiActions = ReturnType<typeof createAiActions>;

/** Everything a model does for the user. What it writes is only shown, and a click decides what becomes of it. */
export function createAiActions(
  { engine, search, platform: { ai: host } }: Services,
  { refreshAi, pickModel, askForConsent }: AiSetupActions,
  { sort }: MailActions,
) {
  /** Work that sends mail to somebody else. */
  const cloudWork = new Set<AbortController>();
  /** New mail that waits to be sorted. */
  const arrivals: Message[] = [];
  let isSorting = false;

  // Switching on Local-Only Mode also stops what has been started.
  useAi.subscribe(({ policy, consent }) => {
    if (!policy.localOnly) return;
    consent?.answer(false);
    for (const work of cloudWork) work.abort();
  });

  // Nobody can use a text any more once its draft is off the screen.
  useUi.subscribe(({ composers }) => {
    const open = new Set(composers.map(({ draft }) => draft.id));
    for (const id of Object.keys(useWriting.getState())) if (!open.has(id)) closeJob(useWriting, id);
  });

  /** Questions about all mail come from the first account. */
  function askerOf(accountId?: string): Asker {
    const accounts = [...engine.accounts.values()];
    const account = accounts.find(({ id }) => id === accountId) ?? accounts[0];
    return {
      me: { name: account?.name || (account?.email ?? ''), emails: accounts.map(({ email }) => email) },
      now: Date.now(),
    };
  }

  /** Runs a task, and asks the user first if somebody would get mail for the first time. Null stands for their no. */
  async function execute<T>(
    task: Task<T>,
    { ref, recipient }: Choice,
    controller: AbortController,
    options: Omit<RunOptions<T>, 'signal'>,
  ): Promise<Answer<T> | null> {
    const { signal } = controller;
    if (recipient !== null) cloudWork.add(controller);
    try {
      const state = aiState();
      const block = blockFor(task.id, ref, options.trigger, state);
      if (block === 'needs-consent' && options.trigger === 'user' && recipient !== null) {
        const prompt = task.write(limitsIn(state, ref));
        if (!(await askForConsent({ ref, recipient, prompt }, signal))) return null;
      }
      return await runTask(task, ref, { host, state: aiState() }, { ...options, signal });
    } finally {
      cloudWork.delete(controller);
    }
  }

  /** Has a text written under a key, in the place of an earlier one. `prepare` returns null if no mail fits. */
  async function run<T>(
    useJobs: JobStore<T>,
    key: string,
    taskId: TaskId,
    prepare: (signal: AbortSignal) => Promise<Task<T> | null>,
  ): Promise<void> {
    useJobs.getState()[key]?.stop();
    const controller = new AbortController();
    const { signal } = controller;
    const stop = () => controller.abort();
    const start: Job<T> = { model: null, value: null, prompt: null, isRunning: true, error: null, stop };
    useJobs.setState({ [key]: start });

    /** Null once the user has closed this one or asked again. */
    const current = () => {
      const job = useJobs.getState()[key];
      return job?.stop === stop ? job : null;
    };
    const update = (patch: Partial<Job<T>>) => {
      const job = current();
      if (job) useJobs.setState({ [key]: { ...job, ...patch } });
    };
    const drop = () => {
      if (current()) closeJob(useJobs, key);
    };
    try {
      const model = await pickModel(ROUTE_OF[taskId]);
      signal.throwIfAborted();
      update({ model });
      const task = await prepare(signal);
      if (!task) return update({ isRunning: false });
      const answer = await execute(task, model, controller, { trigger: 'user', onProgress: update });
      if (answer) update({ ...answer, isRunning: false });
      else drop();
    } catch (error) {
      if (!signal.aborted) update({ error: toAiError(error), isRunning: false });
      // Whoever stops a text halfway can use what is there. Half a list only looks complete.
      else if (typeof current()?.value === 'string') update({ isRunning: false });
      else drop();
    }
  }

  const answer = ({ id, text }: AskedQuestion) =>
    run(useAnswers, id, 'ask', async (signal) => {
      const question = readQuestion(text, Date.now());
      const embed = embedderFor({ host, state: aiState() }, signal);
      const sources = await findSources(question, {
        threads: engine.threads.filter((thread) => !isDiscarded(thread, engine.folders)),
        search,
        messages: (ids) => engine.store.messagesInThreads(ids),
        ...(embed && { embed }),
      });
      return sources.length > 0 ? answerQuestion(askerOf(), sources, question) : null;
    });

  const composedDraft = (id: string) =>
    useUi.getState().composers.find(({ draft }) => draft.id === id)?.draft;
  const signatureOf = ({ accountId }: Draft) => engine.accounts.get(accountId)?.signature ?? '';

  /** The mail that an answer may draw on. A new message has none. */
  async function mailBefore({ threadId, inReplyTo, to, cc, bcc }: Draft): Promise<Message[]> {
    if (threadId === null || inReplyTo === null) return [];
    const { messages } = await engine.conversation(threadId);
    const answered = messages.find(({ messageId }) => messageId === inReplyTo);
    return answered ? mailForAnswer(messages, answered.id, [...to, ...cc, ...bcc]) : [];
  }

  function isMine({ from }: Message): boolean {
    const address = from.email.toLowerCase();
    return [...engine.accounts.values()].some(({ email }) => email.toLowerCase() === address);
  }

  /** The latest message that somebody else wrote says the most about what a conversation needs. */
  async function messageToSort(threadId: string): Promise<Message | undefined> {
    const { messages } = await engine.conversation(threadId);
    return messages.findLast((message) => !isMine(message)) ?? messages.at(-1);
  }

  /** Files one new message. What the user has sorted stays where it is. */
  async function sortArrival(message: Message, controller: AbortController): Promise<void> {
    const canSort = () => {
      const thread = engine.thread(message.threadId);
      return thread !== undefined && thread.sortedBy !== 'user' && isInInbox(thread, engine.folders);
    };
    if (!canSort()) return;
    const choice = choiceFor('triage', aiState());
    if (choice instanceof AiError) throw choice;
    const task = sortMessage(askerOf(message.accountId), message);
    const sorted = await execute(task, choice, controller, { trigger: 'automation' });
    if (sorted && canSort())
      await engine.act([message.threadId], { type: 'sort', ...sorted.value, by: 'ai' });
  }

  function reportSortProblem(problem: AiError): void {
    // Once is enough. Settings show it until sorting works again.
    if (useAi.getState().sortProblem === null) {
      toast.warning('New mail is not being sorted', { description: describeError(problem) });
    }
    useAi.setState({ sortProblem: problem });
  }

  const summarizeThread = (threadId: string) =>
    run(useSummaries, threadId, 'summarize', async () => {
      const { messages } = await engine.conversation(threadId);
      return messages[0] ? summarize(askerOf(messages[0].accountId), messages) : null;
    });

  const findActionItems = (threadId: string) =>
    run(useActionLists, threadId, 'extract', async () => {
      const { messages } = await engine.conversation(threadId);
      return messages[0] ? findActions(askerOf(messages[0].accountId), messages) : null;
    });

  /** Suggests answers to the sender of the latest message. */
  const suggestAnswers = (threadId: string) =>
    run(useReplies, threadId, 'suggest', async () => {
      const { messages } = await engine.conversation(threadId);
      const message = messages.at(-1);
      const account = message && engine.accounts.get(message.accountId);
      if (!account) return null;
      const mail = mailForAnswer(messages, message.id, replyDraft('reply', message, account).to);
      const { tone } = useSettings.getState();
      return suggestReplies(askerOf(account.id), mail, { tone, length: 'short' });
    });

  /** Shows what a model wrote about a conversation. It only writes when there is nothing yet. */
  function openCard<T>(
    kind: CardKind,
    useJobs: JobStore<T>,
    threadId: string,
    write: (threadId: string) => Promise<void>,
  ): void {
    useUi.setState({ reading: true });
    if (threadId in useJobs.getState()) {
      document.querySelector(`[data-ai-card=${kind}]`)?.scrollIntoView({ block: 'nearest' });
    } else {
      void write(threadId);
    }
  }

  return {
    summarizeThread,
    findActionItems,
    suggestAnswers,
    openSummary: (threadId: string) => openCard('summary', useSummaries, threadId, summarizeThread),
    openActionItems: (threadId: string) => openCard('actions', useActionLists, threadId, findActionItems),
    /** The place for suggestions is taken once the user has started an answer. */
    async openSuggestions(threadId: string) {
      const { messages } = await engine.conversation(threadId);
      const latest = messages.at(-1);
      const drafts = [
        ...useUi.getState().composers.map(({ draft }) => draft),
        ...(await engine.store.drafts.all()),
      ];
      if (drafts.some((draft) => draft.threadId === threadId)) {
        toast('You have started an answer already. “Write with AI” in it can finish it.');
      } else if (latest && isMine(latest)) {
        toast('You wrote the last message here, so there is nothing to answer.');
      } else {
        openCard('replies', useReplies, threadId, suggestAnswers);
      }
    },

    /** Turns what is in a draft into a whole message. */
    writeFromNotes: (draftId: string, style: Style) =>
      run(useWriting, draftId, 'draft', async () => {
        const draft = composedDraft(draftId);
        if (!draft) return null;
        const notes = textOfDraft(draft.html, signatureOf(draft));
        return writeDraft(askerOf(draft.accountId), await mailBefore(draft), notes, style);
      }),

    /**
     * Whether everybody who gets the draft now has seen the mail that its suggested text draws on. Somebody may have
     * been added since it was written.
     */
    async mayUseText(draftId: string): Promise<boolean> {
      const draft = composedDraft(draftId);
      if (!draft) return false;
      const used = useWriting.getState()[draftId]?.prompt?.messages ?? [];
      if (used.length === 0) return true;
      const allowed = new Set((await mailBefore(draft)).map(({ id }) => id));
      if (used.every(({ id }) => allowed.has(id))) return true;
      toast.error('Somebody was added who has not seen all the mail behind this text', {
        description: 'Write it again, and it only draws on mail that everybody has seen.',
      });
      return false;
    },

    /** Without a length, the text stays about as long as it is. */
    rewriteDraft: (draftId: string, style: { tone: Tone; length: Length | null }) =>
      run(useWriting, draftId, 'rewrite', () => {
        const draft = composedDraft(draftId);
        const text = draft && textOfDraft(draft.html, signatureOf(draft));
        return Promise.resolve(text ? rewriteText(text, style) : null);
      }),

    askMail(text: string) {
      const question: AskedQuestion = { id: newId(), text: text.trim() };
      if (question.text === '') return;
      useUi.setState({ assistantOpen: true });
      useAi.setState(({ questions }) => ({ questions: [question, ...questions] }));
      return answer(question);
    },
    askAgain: answer,
    forgetQuestion(id: string) {
      closeJob(useAnswers, id);
      useAi.setState(({ questions }) => ({ questions: questions.filter((question) => question.id !== id) }));
    },

    /** Files conversations the way a model would. They all move at the end, so one undo takes them back. */
    async sortWithAi(ids = targetIds()) {
      if (ids.length === 0) return;
      const controller = new AbortController();
      const toastId = newId();
      const stop = { label: 'Stop', onClick: () => controller.abort() };
      const show = (text: string) => toast.loading(text, { id: toastId, duration: Infinity, action: stop });
      const choices = new Map<string, Triage>();
      show(ids.length === 1 ? 'Sorting…' : `Sorting ${ids.length} conversations…`);
      try {
        const model = await pickModel('triage');
        for (const threadId of ids) {
          controller.signal.throwIfAborted();
          const message = await messageToSort(threadId);
          if (!message) continue;
          const task = sortMessage(askerOf(message.accountId), message);
          const sorted = await execute(task, model, controller, { trigger: 'user' });
          if (!sorted) break;
          choices.set(threadId, sorted.value);
          if (ids.length > 1) show(`Sorted ${choices.size} of ${ids.length} conversations…`);
        }
        toast.dismiss(toastId);
      } catch (error) {
        if (controller.signal.aborted) toast.dismiss(toastId);
        else
          toast.error(describeError(toAiError(error)), {
            id: toastId,
            duration: undefined,
            action: undefined,
          });
      }
      const [first] = choices.values();
      if (!first) return;
      await sort(
        choices,
        'ai',
        choices.size === 1 ? `sorted as ${CATEGORY_NAMES[first.category]}` : 'sorted',
      );
    },

    /** Sorts new mail if the user has switched that on, one message after the other. */
    async sortArrivals(messages: readonly Message[]) {
      if (useAiSettings.getState().autoTriage === null) return;
      arrivals.push(...messages);
      if (isSorting) return;
      isSorting = true;
      const controller = new AbortController();
      try {
        await refreshAi();
        for (let next = arrivals.shift(); next; next = arrivals.shift()) {
          try {
            await sortArrival(next, controller);
          } catch (error) {
            if (!(error instanceof AiError && ABOUT_ONE.has(error.code))) throw error;
          }
        }
        useAi.setState({ sortProblem: null });
      } catch (error) {
        arrivals.length = 0;
        const isWanted = useAiSettings.getState().autoTriage !== null && !controller.signal.aborted;
        if (isWanted) reportSortProblem(toAiError(error));
      } finally {
        isSorting = false;
      }
    },
  };
}
