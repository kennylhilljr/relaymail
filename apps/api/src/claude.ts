import { randomUUID } from 'node:crypto';
import type { ClaudeTool } from '@relaymail/ai-core/claude';
import type { ClaudeAnswer, ClaudeRequest } from '@relaymail/platform';

/** How long a page waits for a question before it asks again. */
export const PATIENCE = 20_000;
/** Between two of its questions a page is away for a moment. */
const GRACE = 5000;
const LONGEST_ANSWER = 60_000;
/** A page answers much faster. After this, it was loaded again before the question had reached it. */
export const LOST_AFTER = 5000;
const MOST_WAITING = 20;

const failure = (text: string): ClaudeAnswer => ({ text, isError: true });
const LOCAL_ONLY = failure('Local-Only Mode is on in RelayMail, so Claude gets nothing.');
const AWAY = failure(
  'RelayMail doesn’t answer. The user has to open it and switch on the connection to Claude under Settings > ' +
    'Assistant. It stays off while Local-Only Mode is on.',
);

/**
 * Brings the questions of Claude to the open RelayMail page and the answers back. The server has no mail itself, so
 * nothing can be read while the page is closed or the user has switched the connection off.
 */
export function createClaudeRelay(isLocalOnly: () => boolean) {
  const questions: ClaudeRequest[] = [];
  const asked = new Map<string, (answer: ClaudeAnswer) => void>();
  let page: ((request: ClaudeRequest | null) => void) | null = null;
  let seenAt = -Infinity;

  /** Asks a question that the page has got once more when no answer comes. */
  function askAgain(request: ClaudeRequest): void {
    setTimeout(() => {
      if (!asked.has(request.id)) return;
      if (page) page(request);
      else questions.push(request);
    }, LOST_AFTER);
  }

  return {
    ask(tool: ClaudeTool, input: unknown): Promise<ClaudeAnswer> {
      if (isLocalOnly()) return Promise.resolve(LOCAL_ONLY);
      if ((!page && Date.now() - seenAt > GRACE) || questions.length >= MOST_WAITING) {
        return Promise.resolve(AWAY);
      }
      const request = { id: randomUUID(), tool, input };
      return new Promise((resolve) => {
        const finish = (answer: ClaudeAnswer) => {
          clearTimeout(timer);
          asked.delete(request.id);
          const place = questions.indexOf(request);
          if (place >= 0) questions.splice(place, 1);
          resolve(answer);
        };
        const timer = setTimeout(() => finish(AWAY), LONGEST_ANSWER);
        asked.set(request.id, finish);
        if (page) page(request);
        else questions.push(request);
      });
    },

    /** Waits for the next question. Null means that there was none for a while. */
    next(signal: AbortSignal): Promise<ClaudeRequest | null> {
      // The page was loaded again, and nobody reads what the old one would get.
      page?.(null);
      if (isLocalOnly() || signal.aborted) return Promise.resolve(null);
      seenAt = Date.now();
      const waiting = questions.shift();
      if (waiting) {
        askAgain(waiting);
        return Promise.resolve(waiting);
      }
      return new Promise((resolve) => {
        const finish = (request: ClaudeRequest | null) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', stop);
          page = null;
          if (request) askAgain(request);
          seenAt = signal.aborted ? -Infinity : Date.now();
          resolve(request);
        };
        const stop = () => finish(null);
        const timer = setTimeout(stop, PATIENCE);
        signal.addEventListener('abort', stop, { once: true });
        page = finish;
      });
    },

    answer(id: string, answer: ClaudeAnswer): void {
      seenAt = Date.now();
      // It may have been switched on while the page was looking.
      asked.get(id)?.(isLocalOnly() ? LOCAL_ONLY : answer);
    },
  };
}
