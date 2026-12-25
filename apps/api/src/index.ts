import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { loadConfig } from './config';
import { log } from './log';
import { openDatabase } from './vault';

function start(): void {
  const config = loadConfig(process.env);
  const { host, port, masterKey, dataDir } = config;
  const database = masterKey ? openDatabase(join(dataDir, 'relaymail.db')) : null;
  const { fetch } = createApp({ config, database, log });
  const server = serve({ fetch, hostname: host, port }, (address) => {
    process.stdout.write(`RelayMail API on http://${address.address}:${address.port}\n`);
    if (!masterKey) process.stdout.write('RELAYMAIL_MASTER_KEY is not set, so there is only demo mail.\n');
  });
  server.on('error', (error: NodeJS.ErrnoException) =>
    fail(
      error.code === 'EADDRINUSE'
        ? `Another program already uses port ${port}. Set RELAYMAIL_API_PORT in .env to a free one.`
        : error.message,
    ),
  );
}

function fail(message: string): void {
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

try {
  start();
} catch (error) {
  // A wrong setting is no reason to print where in the code it was noticed.
  fail(error instanceof Error ? error.message : String(error));
}
