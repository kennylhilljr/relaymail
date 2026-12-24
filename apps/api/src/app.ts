import { Hono } from 'hono';

export function createApp(): Hono {
  const app = new Hono().basePath('/api');
  app.get('/health', (c) => c.json({ ok: true }));
  return app;
}
