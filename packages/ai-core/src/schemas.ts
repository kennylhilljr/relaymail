import { z } from 'zod';

export const ProviderIdSchema = z.enum(['google', 'anthropic', 'openai', 'ollama']);

export const ModelRefSchema = z.object({ provider: ProviderIdSchema, model: z.string().min(1) });
export type ModelRef = z.infer<typeof ModelRefSchema>;

export const ModelLimitsSchema = z.object({
  /** Context window to ask Ollama for, in tokens. Null for cloud models, which have a fixed one. */
  numCtx: z.number().int().min(2048).max(1_048_576).nullable(),
  /** Most tokens of mail to put in one prompt. */
  maxEmailTokens: z.number().int().min(256).max(1_048_576),
});
export type ModelLimits = z.infer<typeof ModelLimitsSchema>;

/** What the user decided about one provider. Its key and the Ollama address are with the host, not here. */
export const AIProviderConfigSchema = z.object({
  provider: ProviderIdSchema,
  /**
   * When the user agreed to send mail to a recipient. For a cloud provider that is the provider itself, for
   * Ollama the host outside the user's network that runs the model.
   */
  consents: z.record(z.string(), z.number().int()),
  /** Keyed by model name. Models without an entry use the defaults. */
  limits: z.record(z.string(), ModelLimitsSchema),
});
export type AIProviderConfig = z.infer<typeof AIProviderConfigSchema>;

export const RouteIdSchema = z.enum(['triage', 'summary', 'writing']);
export type RouteId = z.infer<typeof RouteIdSchema>;

export const AiSettingsSchema = z.object({
  /** The model for each kind of work. Null picks an installed Ollama model. */
  routes: z.record(RouteIdSchema, ModelRefSchema.nullable()),
  providers: z.record(ProviderIdSchema, AIProviderConfigSchema),
  /** Who may sort new mail on its own: a recipient, "local", or null when that is off. */
  autoTriage: z.string().nullable(),
  /** Ollama model that ranks mail by meaning when the user asks a question. */
  embeddingModel: z.string().nullable(),
  /** Claude's own apps may read mail and the calendar. Settings from before this existed don't have it. */
  claudeConnection: z.boolean().default(false),
});
export type AiSettings = z.infer<typeof AiSettingsSchema>;

const provider = (id: AIProviderConfig['provider']): AIProviderConfig => ({
  provider: id,
  consents: {},
  limits: {},
});

export const DEFAULT_AI_SETTINGS: AiSettings = {
  routes: { triage: null, summary: null, writing: null },
  providers: {
    google: provider('google'),
    anthropic: provider('anthropic'),
    openai: provider('openai'),
    ollama: provider('ollama'),
  },
  autoTriage: null,
  embeddingModel: null,
  claudeConnection: false,
};
