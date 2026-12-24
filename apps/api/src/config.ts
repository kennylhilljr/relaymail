import { z } from 'zod';

const EnvSchema = z.object({
  RELAYMAIL_API_PORT: z.coerce.number().int().min(1).max(65535).default(8787),
});

export interface ApiConfig {
  host: string;
  port: number;
}

/** Reads settings once at startup and stops with a readable message when one is wrong. */
export function loadConfig(env: NodeJS.ProcessEnv): ApiConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid API settings.\n${z.prettifyError(parsed.error)}`);
  return { host: '127.0.0.1', port: parsed.data.RELAYMAIL_API_PORT };
}
