import type { AiProviderId, HostErrorCode } from '@relaymail/platform';
import { z } from 'zod';

const MESSAGES = {
  'local-only': 'Local-Only Mode is on, so nothing goes to a cloud model.',
  'automation-off': 'Automatic sorting is off for this model.',
  'needs-consent': "You haven't agreed to send mail to this provider yet.",
  'ollama-unreachable': "Can't reach Ollama. Check that it is running.",
  'no-model': 'Ollama has no model that can write yet. Download one in Settings.',
  'model-missing': "This model isn't available. Choose another one in Settings.",
  'no-host': "Cloud models need the RelayMail server, and it isn't running.",
  'no-key': 'This provider needs an API key. Add it in Settings.',
  'key-rejected': 'The key was not accepted. Check it in Settings.',
  offline: "Can't reach the provider. Check your connection.",
  busy: 'The provider is busy or limits your requests. Try again in a moment.',
  'too-long': 'This is more text than the model can take in at once.',
  'cut-off': 'The answer reached the length limit and stops early.',
  refused: 'The model declined to answer.',
  'bad-output': "The model's answer couldn't be read. Try again or choose another model.",
  failed: 'The request failed.',
} as const;

export type AiErrorCode = keyof typeof MESSAGES;

/** A failure to show to the user. Errors end up in logs, so this must never hold mail or a prompt. */
export class AiError extends Error {
  override readonly name = 'AiError';

  constructor(
    readonly code: AiErrorCode,
    /** What the provider said about it, for the screen only. */
    readonly detail: string | null = null,
  ) {
    super(MESSAGES[code]);
  }
}

const FROM_HOST: Record<HostErrorCode, AiErrorCode> = {
  'local-only': 'local-only',
  'not-allowed': 'failed',
  'no-key': 'no-key',
  unreachable: 'offline',
  'no-host': 'no-host',
};
const HostErrorSchema = z.object({ code: z.enum(Object.keys(FROM_HOST) as HostErrorCode[]) });

const TOO_LONG = /too long|context (?:length|window|size)|token count .*exceeds/i;

/** Reads the status of an answer that isn't one, with what the provider wrote about it. */
export function fromStatus(status: number | null, message: string): AiError {
  const detail = message.trim() || (status === null ? null : `The status was ${status}.`);
  if (status === 413 || TOO_LONG.test(message)) return new AiError('too-long');
  // Google reports a wrong key as a bad request. The message can repeat a part of the key, so it stays out.
  if (status === 401 || /\bapi key\b/i.test(message)) return new AiError('key-rejected');
  if (status === 404) return new AiError('model-missing', detail);
  if (status === 429 || status === 503 || status === 529) return new AiError('busy', detail);
  return new AiError('failed', detail);
}

/** Turns what `AiHost.fetch` rejects with into an error for the user. Anything else stays as it is. */
export function fromHost(error: unknown, provider: AiProviderId): unknown {
  const { data } = HostErrorSchema.safeParse(error);
  if (!data) return error;
  const isOllama = provider === 'ollama' && data.code === 'unreachable';
  return new AiError(isOllama ? 'ollama-unreachable' : FROM_HOST[data.code]);
}
