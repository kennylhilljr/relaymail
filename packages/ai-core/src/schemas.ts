import { z } from 'zod';

export const ProviderIdSchema = z.enum(['google', 'anthropic', 'openai', 'ollama']);

/** A cloud provider the user can connect with their own key. The key itself lives with the host, not here. */
const CloudProviderConfigSchema = z.object({
  provider: z.enum(['google', 'anthropic', 'openai']),
  /** When the user agreed to send mail to this provider, or null if they haven't. */
  consentedAt: z.number().int().nullable(),
});

export const ModelLimitsSchema = z.object({
  /** Context window requested from Ollama, in tokens. */
  numCtx: z.number().int().min(1024).max(1_048_576),
  /** Most tokens of mail to put in one prompt. */
  maxEmailTokens: z.number().int().min(256).max(1_048_576),
});
export type ModelLimits = z.infer<typeof ModelLimitsSchema>;

const OllamaProviderConfigSchema = z.object({
  provider: z.literal('ollama'),
  baseUrl: z.url({ protocol: /^https?$/ }),
  /** Keyed by model name. Models without an entry use the defaults. */
  limits: z.record(z.string(), ModelLimitsSchema),
});

export const AIProviderConfigSchema = z.discriminatedUnion('provider', [
  CloudProviderConfigSchema,
  OllamaProviderConfigSchema,
]);
export type AIProviderConfig = z.infer<typeof AIProviderConfigSchema>;
