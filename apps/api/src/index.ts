import { serve } from '@hono/node-server';
import { createApp } from './app';
import { loadConfig } from './config';

const config = loadConfig(process.env);

serve({ fetch: createApp().fetch, hostname: config.host, port: config.port }, ({ address, port }) => {
  process.stdout.write(`RelayMail API on http://${address}:${port}\n`);
});
