import type { AiHost } from '@relaymail/platform';
import { z } from 'zod';
import { catalogModels, type CloudProviderId } from './catalog';
import { fromHost, fromStatus } from './errors';
import { CLOUD_APIS } from './host';

/** Models that make or read something other than text, or that answer in another way than the rest. */
const OTHER_WORK =
  /audio|codex|computer|embedding|image|instruct|live|moderation|realtime|research|robotics|search|transcribe|tts/;

const IdsSchema = z
  .object({ data: z.array(z.object({ id: z.string() })) })
  .transform(({ data }) => data.map(({ id }) => id));

const LISTS: Record<CloudProviderId, { path: string; names: z.ZodType<string[]> }> = {
  google: {
    path: '/v1beta/models?pageSize=1000',
    names: z
      .object({
        models: z.array(
          z.object({ name: z.string(), supportedGenerationMethods: z.array(z.string()).default([]) }),
        ),
      })
      .transform(({ models }) =>
        models
          .filter(({ supportedGenerationMethods }) => supportedGenerationMethods.includes('generateContent'))
          .map(({ name }) => name.replace(/^models\//, '')),
      ),
  },
  anthropic: { path: '/v1/models?limit=1000', names: IdsSchema },
  openai: {
    path: '/v1/models',
    names: IdsSchema.transform((names) => names.filter((name) => /^(?:chatgpt|gpt|o\d)/.test(name))),
  },
};
const FailureSchema = z.object({ error: z.object({ message: z.string() }) });

/** Asks a provider which models a saved key can use. Those that RelayMail suggests come first, then the newest. */
export async function listCloudModels(
  host: AiHost,
  provider: CloudProviderId,
  signal?: AbortSignal,
): Promise<string[]> {
  const { path, names } = LISTS[provider];
  // Only Anthropic reads this header, and it insists on it.
  const headers = { 'anthropic-version': '2023-06-01' };
  const response = await host
    .fetch(provider, CLOUD_APIS[provider].origin + path, { headers, signal })
    .catch((error: unknown) => {
      throw fromHost(error, provider);
    });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw fromStatus(response.status, FailureSchema.safeParse(data).data?.error.message ?? '');
  }
  const usable = names.parse(data).filter((name) => !OTHER_WORK.test(name));
  const suggested = catalogModels(provider).filter((name) => usable.includes(name));
  const others = usable.filter((name) => !suggested.includes(name));
  return [...suggested, ...others.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))];
}
