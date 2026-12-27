import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';

/** True for names and addresses that always mean this machine. */
export function isLoopback(host: string): boolean {
  return /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/i.test(host);
}

const OriginSchema = z.string().transform((text, context) => {
  const url = URL.canParse(text) ? new URL(text) : null;
  if (url && /^https?:$/.test(url.protocol) && url.href === `${url.origin}/`) return url.origin;
  const message = 'Has to be an address without a path, such as https://mail.example.com';
  context.addIssue({ code: 'custom', message });
  return z.NEVER;
});

const MasterKeySchema = z.string().transform((text, context) => {
  const key = Buffer.from(text, 'base64');
  if (key.length === 32 && key.toString('base64') === text) return key;
  const message = 'Has to be 32 random bytes in base64. Make one with: openssl rand -base64 32';
  context.addIssue({ code: 'custom', message });
  return z.NEVER;
});

const FolderSchema = z.string().transform((path) => resolve(path.replace(/^~(?=\/|$)/, homedir())));

const EnvSchema = z
  .object({
    RELAYMAIL_API_HOST: z.string().default('127.0.0.1'),
    RELAYMAIL_API_PORT: z.coerce.number().int().min(1).max(65535).default(7993),
    RELAYMAIL_PUBLIC_URL: OriginSchema.optional(),
    RELAYMAIL_WEB_DIR: FolderSchema.refine((path) => existsSync(join(path, 'index.html')), {
      error: 'Has no index.html in it. Run pnpm build first. The path counts from apps/api.',
    }).optional(),
    RELAYMAIL_DATA_DIR: FolderSchema.default(join(homedir(), '.relaymail')),
    RELAYMAIL_MASTER_KEY: MasterKeySchema.optional(),
    RELAYMAIL_ACCESS_PASSWORD: z.string().min(12, 'Needs at least 12 characters').optional(),
    RELAYMAIL_GOOGLE_CLIENT_ID: z.string().optional(),
    RELAYMAIL_GOOGLE_CLIENT_SECRET: z.string().optional(),
    RELAYMAIL_MICROSOFT_CLIENT_ID: z.string().optional(),
    RELAYMAIL_MICROSOFT_CLIENT_SECRET: z.string().optional(),
    RELAYMAIL_MICROSOFT_TENANT: z
      .string()
      .regex(/^[\w.-]+$/, 'Has to be a tenant ID, a domain, or common')
      .default('common'),
  })
  .superRefine((env, context) => {
    const complain = (name: string, message: string) =>
      context.addIssue({ code: 'custom', path: [name], message });
    for (const provider of ['GOOGLE', 'MICROSOFT'] as const) {
      const id = `RELAYMAIL_${provider}_CLIENT_ID` as const;
      const secret = `RELAYMAIL_${provider}_CLIENT_SECRET` as const;
      // Microsoft gives apps that run on somebody's own computer no secret.
      if (provider === 'GOOGLE' && env[id] && !env[secret]) complain(secret, `Is needed together with ${id}`);
      if (env[secret] && !env[id]) complain(id, `Is needed together with ${secret}`);
    }
    const page = env.RELAYMAIL_PUBLIC_URL ? new URL(env.RELAYMAIL_PUBLIC_URL) : null;
    const isPublic = page !== null && !isLoopback(page.hostname);
    if ((isPublic || !isLoopback(env.RELAYMAIL_API_HOST)) && !env.RELAYMAIL_ACCESS_PASSWORD) {
      complain('RELAYMAIL_ACCESS_PASSWORD', 'Is needed as soon as other computers can reach RelayMail');
    }
    if (isPublic && page.protocol === 'http:') {
      complain('RELAYMAIL_PUBLIC_URL', 'Has to start with https, or everyone on the way can read the mail');
    }
  });

/** What Google or Microsoft knows this RelayMail as. */
export interface Registration {
  clientId: string;
  /** Null for an app that Microsoft lists under "Mobile and desktop applications". */
  clientSecret: string | null;
}

export interface ApiConfig {
  host: string;
  port: number;
  /** Where people open RelayMail. Only pages from there may change anything. */
  publicUrl: string;
  /** Where Google and Microsoft send the browser back to, without the path. */
  callbackUrl: string;
  /** Folder of the built web app, when this server shows that too. */
  webDir: string | null;
  dataDir: string;
  /** Encrypts what the server keeps. When there is none, the server makes its own. */
  masterKey: Buffer | null;
  password: string | null;
  /** The registrations from the settings. One that was saved in the app goes before these. */
  gmail: Registration | null;
  microsoft: Registration | null;
  /** The kinds of Microsoft accounts that may sign in. */
  microsoftTenant: string;
}

/** Reads settings once at startup and stops with a readable message when one is wrong. */
export function loadConfig(env: NodeJS.ProcessEnv): ApiConfig {
  // An empty line in a .env file means that nobody has filled it in yet.
  const given = Object.fromEntries(Object.entries(env).filter(([, value]) => value?.trim()));
  const parsed = EnvSchema.safeParse(given);
  if (!parsed.success) throw new Error(`Invalid API settings.\n${z.prettifyError(parsed.error)}`);
  const settings = parsed.data;

  const own = `http://localhost:${settings.RELAYMAIL_API_PORT}`;
  const webDir = settings.RELAYMAIL_WEB_DIR ?? null;
  const registration = (clientId?: string, clientSecret?: string): Registration | null =>
    clientId ? { clientId, clientSecret: clientSecret ?? null } : null;
  return {
    host: settings.RELAYMAIL_API_HOST,
    port: settings.RELAYMAIL_API_PORT,
    // During development the page comes from Vite, which passes requests on to this server.
    publicUrl: settings.RELAYMAIL_PUBLIC_URL ?? (webDir ? own : 'http://localhost:5173'),
    callbackUrl: settings.RELAYMAIL_PUBLIC_URL ?? own,
    webDir,
    dataDir: settings.RELAYMAIL_DATA_DIR,
    masterKey: settings.RELAYMAIL_MASTER_KEY ?? null,
    password: settings.RELAYMAIL_ACCESS_PASSWORD ?? null,
    gmail: registration(settings.RELAYMAIL_GOOGLE_CLIENT_ID, settings.RELAYMAIL_GOOGLE_CLIENT_SECRET),
    microsoft: registration(
      settings.RELAYMAIL_MICROSOFT_CLIENT_ID,
      settings.RELAYMAIL_MICROSOFT_CLIENT_SECRET,
    ),
    microsoftTenant: settings.RELAYMAIL_MICROSOFT_TENANT,
  };
}
