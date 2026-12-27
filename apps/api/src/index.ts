import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { askThrough, bridgePort, startBridge } from './claude-bridge';
import { loadConfig } from './config';
import { log } from './log';
import { ownMasterKey } from './master-key';
import { openDatabase } from './vault';

function start(): void {
  const settings = loadConfig(process.env);
  const { host, port, dataDir, webDir, publicUrl } = settings;
  const config = { ...settings, masterKey: settings.masterKey ?? ownMasterKey(dataDir) };
  const database = openDatabase(join(dataDir, 'relaymail.db'));
  const { fetch } = createApp({ config, database, log });
  const server = serve({ fetch, hostname: host, port }, (address) => {
    const own = `http://${address.address}:${address.port}`;
    process.stdout.write(webDir ? `Open RelayMail at ${publicUrl}\n` : `RelayMail API on ${own}\n`);
  });
  server.on('error', (error: NodeJS.ErrnoException) =>
    fail(
      error.code === 'EADDRINUSE'
        ? `Port ${port} is taken. If the RelayMail app is open, it runs this server already: open http://localhost:${port}. ` +
            'Otherwise set RELAYMAIL_API_PORT in .env to a free port.'
        : error.message,
    ),
  );
}

function fail(message: string): void {
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

// The Mac app holds the other end of this pipe. When the app is gone, however it ended, so is its server.
if (process.argv.includes('--with-app')) process.stdin.on('close', () => process.exit()).resume();

try {
  const port = bridgePort(process.argv);
  if (port === null) start();
  // Claude has started this. It talks to the server that runs already.
  else startBridge(askThrough(port, loadConfig(process.env).password, fetch));
} catch (error) {
  // A wrong setting is no reason to print where in the code it was noticed.
  fail(error instanceof Error ? error.message : String(error));
}
