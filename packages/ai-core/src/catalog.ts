import type { AiProviderId } from '@relaymail/platform';

/**
 * Fallback model names, checked against provider docs on 2026-12-24. This is the only file that names
 * cloud models. When a key is saved, the picker lists the provider's live models as well.
 * Ollama has no entry because its models come from the user's machine.
 */
export type CloudProviderId = Exclude<AiProviderId, 'ollama'>;

export const PROVIDER_NAMES: Record<AiProviderId, string> = {
  google: 'Google Gemini',
  anthropic: 'Anthropic Claude',
  openai: 'OpenAI GPT',
  ollama: 'Ollama',
};

export const CLOUD_MODELS: Record<CloudProviderId, { fast: string; deep: string; more: string[] }> = {
  google: { fast: 'gemini-helium', deep: 'gemini-4-carbon', more: ['gemini-4-neon'] },
  anthropic: { fast: 'claude-haiku-5-5', deep: 'claude-sonnet-5-6', more: ['claude-opus-5-6'] },
  openai: { fast: 'gpt-6-luna', deep: 'gpt-6.2-sol', more: ['gpt-6.3-astra'] },
};

export const CLOUD_PROVIDERS = Object.keys(CLOUD_MODELS) as CloudProviderId[];

export function catalogModels(provider: CloudProviderId): string[] {
  const { fast, deep, more } = CLOUD_MODELS[provider];
  return [fast, deep, ...more];
}
